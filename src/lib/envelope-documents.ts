import { createHash, randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";

import {
  type DbExecutor,
  getDb,
  queryMany,
} from "./db/connection.ts";

export type EnvelopeDocumentRecord = {
  createdAt: number;
  envelopeId: string;
  id: string;
  originalFilename: string;
  originalSha256: string;
  pageCount: number;
  pageEnd: number;
  pageStart: number;
  position: number;
  signedSha256: string | null;
  signedStoragePath: string | null;
  storagePath: string;
  title: string;
};

export type NewEnvelopeDocumentInput = {
  id?: string;
  originalFilename: string;
  originalSha256: string;
  pageCount: number;
  pageEnd: number;
  pageStart: number;
  position: number;
  storagePath: string;
  title: string;
};

export type KitPdfInput = {
  bytes: Uint8Array;
  originalFilename: string;
  title: string;
};

export type MergedKitResult = {
  documents: Array<{
    bytes: Uint8Array;
    id: string;
    originalFilename: string;
    originalSha256: string;
    pageCount: number;
    pageEnd: number;
    pageStart: number;
    position: number;
    title: string;
  }>;
  mergedBytes: Uint8Array;
  mergedSha256: string;
  totalPageCount: number;
};

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Mescla múltiplos PDFs em um único PDF ordenado para assinatura contínua em 1 link,
 * preservando o range exato de páginas (`pageStart..pageEnd`) e o SHA-256 original
 * de cada documento individual do kit.
 */
export async function mergeKitPdfDocuments(
  inputs: KitPdfInput[],
): Promise<MergedKitResult> {
  if (inputs.length === 0) {
    throw new Error("Informe pelo menos um documento PDF para o envelope.");
  }

  if (inputs.length === 1) {
    const only = inputs[0]!;
    const loaded = await PDFDocument.load(only.bytes, {
      ignoreEncryption: false,
    });
    const pageCount = Math.max(1, loaded.getPageCount());
    const hash = sha256Hex(only.bytes);

    return {
      documents: [
        {
          bytes: only.bytes,
          id: `doc_${randomUUID()}`,
          originalFilename: only.originalFilename,
          originalSha256: hash,
          pageCount,
          pageEnd: pageCount,
          pageStart: 1,
          position: 1,
          title: only.title.trim() || only.originalFilename.replace(/\.pdf$/i, ""),
        },
      ],
      mergedBytes: only.bytes,
      mergedSha256: hash,
      totalPageCount: pageCount,
    };
  }

  const merged = await PDFDocument.create();
  const docs: MergedKitResult["documents"] = [];
  let cursor = 1;

  for (let i = 0; i < inputs.length; i += 1) {
    const item = inputs[i]!;
    const source = await PDFDocument.load(item.bytes, {
      ignoreEncryption: false,
    });
    const indices = source.getPageIndices();
    const copied = await merged.copyPages(source, indices);
    for (const page of copied) {
      merged.addPage(page);
    }
    const pageCount = Math.max(1, indices.length);
    const pageStart = cursor;
    const pageEnd = cursor + pageCount - 1;
    cursor = pageEnd + 1;

    docs.push({
      bytes: item.bytes,
      id: `doc_${randomUUID()}`,
      originalFilename: item.originalFilename,
      originalSha256: sha256Hex(item.bytes),
      pageCount,
      pageEnd,
      pageStart,
      position: i + 1,
      title: item.title.trim() || item.originalFilename.replace(/\.pdf$/i, "") || `Documento ${i + 1}`,
    });
  }

  const mergedBytes = new Uint8Array(await merged.save());
  return {
    documents: docs,
    mergedBytes,
    mergedSha256: sha256Hex(mergedBytes),
    totalPageCount: Math.max(1, cursor - 1),
  };
}

export async function insertEnvelopeDocuments(
  envelopeId: string,
  documents: NewEnvelopeDocumentInput[],
  database: DbExecutor = getDb(),
): Promise<void> {
  for (const doc of documents) {
    const id = doc.id ?? `doc_${randomUUID()}`;
    await database.query(
      `
        INSERT INTO public.envelope_documents (
          id,
          envelope_id,
          position,
          title,
          original_filename,
          storage_path,
          original_sha256,
          page_count,
          page_start,
          page_end
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (envelope_id, position) DO UPDATE SET
          title = EXCLUDED.title,
          original_filename = EXCLUDED.original_filename,
          storage_path = EXCLUDED.storage_path,
          original_sha256 = EXCLUDED.original_sha256,
          page_count = EXCLUDED.page_count,
          page_start = EXCLUDED.page_start,
          page_end = EXCLUDED.page_end
      `,
      [
        id,
        envelopeId,
        doc.position,
        doc.title,
        doc.originalFilename,
        doc.storagePath,
        doc.originalSha256,
        doc.pageCount,
        doc.pageStart,
        doc.pageEnd,
      ],
    );
  }
}

export async function listEnvelopeDocuments(
  envelopeId: string,
  database: DbExecutor = getDb(),
): Promise<EnvelopeDocumentRecord[]> {
  try {
    return await queryMany<EnvelopeDocumentRecord>(
      database,
      `
        SELECT
          id,
          envelope_id AS "envelopeId",
          position,
          title,
          original_filename AS "originalFilename",
          storage_path AS "storagePath",
          signed_storage_path AS "signedStoragePath",
          original_sha256 AS "originalSha256",
          signed_sha256 AS "signedSha256",
          page_count AS "pageCount",
          page_start AS "pageStart",
          page_end AS "pageEnd",
          created_at AS "createdAt"
        FROM public.envelope_documents
        WHERE envelope_id = $1
        ORDER BY position ASC
      `,
      [envelopeId],
    );
  } catch {
    // Legacy database before migration
    return [];
  }
}

export function resolveDocumentIdForPage(
  documents: Pick<EnvelopeDocumentRecord, "id" | "pageEnd" | "pageStart">[],
  pageNumber: number,
): string | null {
  for (const doc of documents) {
    if (pageNumber >= doc.pageStart && pageNumber <= doc.pageEnd) {
      return doc.id;
    }
  }
  return documents[0]?.id ?? null;
}
