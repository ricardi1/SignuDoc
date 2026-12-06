import { randomUUID } from "node:crypto";

import {
  type DbExecutor,
  getDb,
  queryMany,
  queryOne,
} from "./db/connection.ts";
import { sha256Hex } from "./services/pdf-seal.ts";
import { createStorageService, type StorageService } from "./services/storage.ts";

export const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
]);

export type DraftSignerAttachmentInput = {
  id?: string;
  label: string;
  required: boolean;
};

export type SignerAttachmentRecord = {
  blobUrl: string | null;
  createdAt: number;
  envelopeId: string;
  fileName: string | null;
  fileSize: number | null;
  id: string;
  label: string;
  mimeType: string | null;
  required: boolean;
  sha256Hash: string | null;
  signerId: string;
  uploadedAt: number | null;
};

export class SignerAttachmentError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "SignerAttachmentError";
    this.statusCode = statusCode;
  }
}

type AttachmentRow = {
  blobUrl: string | null;
  createdAt: number;
  envelopeId: string;
  fileName: string | null;
  fileSize: number | null;
  id: string;
  label: string;
  mimeType: string | null;
  required: boolean;
  sha256Hash: string | null;
  signerId: string;
  uploadedAt: number | null;
};

function mapAttachmentRow(row: AttachmentRow): SignerAttachmentRecord {
  return {
    blobUrl: row.blobUrl,
    createdAt: Number(row.createdAt),
    envelopeId: row.envelopeId,
    fileName: row.fileName,
    fileSize: row.fileSize !== null ? Number(row.fileSize) : null,
    id: row.id,
    label: row.label,
    mimeType: row.mimeType,
    required: Boolean(row.required),
    sha256Hash: row.sha256Hash,
    signerId: row.signerId,
    uploadedAt: row.uploadedAt !== null ? Number(row.uploadedAt) : null,
  };
}

export async function listAttachmentsForEnvelope(
  envelopeId: string,
  database: DbExecutor = getDb(),
): Promise<SignerAttachmentRecord[]> {
  const rows = await queryMany<AttachmentRow>(
    database,
    `
      SELECT
        id,
        envelope_id AS "envelopeId",
        signer_id AS "signerId",
        label,
        required,
        file_name AS "fileName",
        mime_type AS "mimeType",
        file_size AS "fileSize",
        blob_url AS "blobUrl",
        sha256_hash AS "sha256Hash",
        uploaded_at AS "uploadedAt",
        created_at AS "createdAt"
      FROM signer_attachments
      WHERE envelope_id = $1
      ORDER BY created_at ASC, id ASC
    `,
    [envelopeId],
  );

  return rows.map(mapAttachmentRow);
}

export async function listAttachmentsForSigner(
  signerId: string,
  database: DbExecutor = getDb(),
): Promise<SignerAttachmentRecord[]> {
  const rows = await queryMany<AttachmentRow>(
    database,
    `
      SELECT
        id,
        envelope_id AS "envelopeId",
        signer_id AS "signerId",
        label,
        required,
        file_name AS "fileName",
        mime_type AS "mimeType",
        file_size AS "fileSize",
        blob_url AS "blobUrl",
        sha256_hash AS "sha256Hash",
        uploaded_at AS "uploadedAt",
        created_at AS "createdAt"
      FROM signer_attachments
      WHERE signer_id = $1
      ORDER BY created_at ASC, id ASC
    `,
    [signerId],
  );

  return rows.map(mapAttachmentRow);
}

export async function getAttachmentForEnvelope(
  envelopeId: string,
  attachmentId: string,
  database: DbExecutor = getDb(),
): Promise<SignerAttachmentRecord | null> {
  const row = await queryOne<AttachmentRow>(
    database,
    `
      SELECT
        id,
        envelope_id AS "envelopeId",
        signer_id AS "signerId",
        label,
        required,
        file_name AS "fileName",
        mime_type AS "mimeType",
        file_size AS "fileSize",
        blob_url AS "blobUrl",
        sha256_hash AS "sha256Hash",
        uploaded_at AS "uploadedAt",
        created_at AS "createdAt"
      FROM signer_attachments
      WHERE envelope_id = $1 AND id = $2
      LIMIT 1
    `,
    [envelopeId, attachmentId],
  );

  return row ? mapAttachmentRow(row) : null;
}

/**
 * Replaces draft attachment requests for an envelope inside a transaction.
 */
export async function replaceDraftSignerAttachments(
  envelopeId: string,
  entries: ReadonlyArray<{
    attachments: readonly DraftSignerAttachmentInput[];
    signerId: string;
  }>,
  tx: DbExecutor,
): Promise<void> {
  await tx.query(`DELETE FROM signer_attachments WHERE envelope_id = $1`, [
    envelopeId,
  ]);

  const now = Math.floor(Date.now() / 1000);

  for (const entry of entries) {
    for (const attachment of entry.attachments) {
      const id = attachment.id?.trim() || randomUUID();
      await tx.query(
        `
          INSERT INTO signer_attachments (
            id, envelope_id, signer_id, label, required, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6)
        `,
        [
          id,
          envelopeId,
          entry.signerId,
          attachment.label.trim(),
          attachment.required,
          now,
        ],
      );
    }
  }
}

/**
 * Validação estrita por assinatura binária real (magic bytes).
 * Aceita exclusivamente:
 * - PDF:  25 50 44 46 (%PDF)
 * - JPEG: FF D8 FF
 * - PNG:  89 50 4E 47 0D 0A 1A 0A
 * Rejeita SVG, HTML, scripts e arquivos renomeados.
 */
export function detectAttachmentMimeFromMagicBytes(
  body: Uint8Array,
): "application/pdf" | "image/jpeg" | "image/png" | null {
  if (body.length >= 4) {
    // %PDF
    if (
      body[0] === 0x25 &&
      body[1] === 0x50 &&
      body[2] === 0x44 &&
      body[3] === 0x46
    ) {
      return "application/pdf";
    }
    // JPEG (FF D8 FF)
    if (body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) {
      return "image/jpeg";
    }
  }

  if (body.length >= 8) {
    // PNG (89 50 4E 47 0D 0A 1A 0A)
    if (
      body[0] === 0x89 &&
      body[1] === 0x50 &&
      body[2] === 0x4e &&
      body[3] === 0x47 &&
      body[4] === 0x0d &&
      body[5] === 0x0a &&
      body[6] === 0x1a &&
      body[7] === 0x0a
    ) {
      return "image/png";
    }
  }

  return null;
}

function extensionForMimeType(mimeType: string): string {
  if (mimeType === "application/pdf") return "pdf";
  if (mimeType === "image/png") return "png";
  return "jpg";
}

export async function saveUploadedSignerAttachment(
  input: {
    attachmentId: string;
    body: Uint8Array;
    envelopeId: string;
    fileName: string;
    mimeType: string;
    signerId: string;
  },
  {
    database = getDb(),
    storageService = createStorageService(),
  }: {
    database?: DbExecutor;
    storageService?: StorageService;
  } = {},
): Promise<SignerAttachmentRecord> {
  const existing = await queryOne<AttachmentRow>(
    database,
    `
      SELECT
        id,
        envelope_id AS "envelopeId",
        signer_id AS "signerId",
        label,
        required,
        file_name AS "fileName",
        mime_type AS "mimeType",
        file_size AS "fileSize",
        blob_url AS "blobUrl",
        sha256_hash AS "sha256Hash",
        uploaded_at AS "uploadedAt",
        created_at AS "createdAt"
      FROM signer_attachments
      WHERE id = $1 AND envelope_id = $2 AND signer_id = $3
      LIMIT 1
    `,
    [input.attachmentId, input.envelopeId, input.signerId],
  );

  if (!existing) {
    throw new SignerAttachmentError(
      "Solicitação de anexo não encontrada para este signatário.",
      404,
    );
  }

  if (input.body.length === 0) {
    throw new SignerAttachmentError("O arquivo enviado está vazio.", 400);
  }

  if (input.body.length > MAX_ATTACHMENT_SIZE_BYTES) {
    throw new SignerAttachmentError(
      "O anexo excede o limite máximo de 10 MB.",
      413,
    );
  }

  const resolvedMime = detectAttachmentMimeFromMagicBytes(input.body);
  if (!resolvedMime) {
    throw new SignerAttachmentError(
      "Arquivo inválido ou não suportado. Envie apenas PDF, JPG ou PNG autênticos.",
      400,
    );
  }

  const safeFileName = input.fileName
    .replace(/[/\\]/g, "_")
    .trim()
    .slice(0, 200) || "anexo";
  const sha256Hash = sha256Hex(input.body);
  const ext = extensionForMimeType(resolvedMime);
  const storageKey = `envelopes/${input.envelopeId}/attachments/${input.signerId}/${input.attachmentId}-${randomUUID()}.${ext}`;
  const uploadedAt = Math.floor(Date.now() / 1000);

  await storageService.putObject({
    body: input.body,
    contentType: resolvedMime,
    key: storageKey,
  });

  await database.query(
    `
      UPDATE signer_attachments
      SET
        file_name = $1,
        mime_type = $2,
        file_size = $3,
        blob_url = $4,
        sha256_hash = $5,
        uploaded_at = $6
      WHERE id = $7 AND envelope_id = $8 AND signer_id = $9
    `,
    [
      safeFileName,
      resolvedMime,
      input.body.length,
      storageKey,
      sha256Hash,
      uploadedAt,
      input.attachmentId,
      input.envelopeId,
      input.signerId,
    ],
  );

  if (existing.blobUrl && existing.blobUrl !== storageKey) {
    await storageService.deleteObject(existing.blobUrl).catch(() => undefined);
  }

  return {
    blobUrl: storageKey,
    createdAt: Number(existing.createdAt),
    envelopeId: existing.envelopeId,
    fileName: safeFileName,
    fileSize: input.body.length,
    id: existing.id,
    label: existing.label,
    mimeType: resolvedMime,
    required: Boolean(existing.required),
    sha256Hash,
    signerId: existing.signerId,
    uploadedAt,
  };
}
