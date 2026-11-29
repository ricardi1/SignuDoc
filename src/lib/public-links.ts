import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";

import {
  type DbExecutor,
  type DbPool,
  getDb,
  queryOne,
  withTransaction,
} from "./db/connection.ts";
import { deadlineFromDays } from "./envelope-deadline.ts";
import {
  isValidBrazilPhone,
  normalizeBrazilPhone,
} from "./phone.ts";
import { emailSchema, nameSchema } from "./schemas/common.ts";
import { recordAuditEvent } from "./services/audit.ts";
import { issueSigningLink } from "./services/signing-links.ts";
import { isValidTaxId, normalizeTaxId } from "./tax-id.ts";
import { createDraftFromTemplate } from "./templates.ts";
import { DEFAULT_ENVELOPE_DEADLINE_DAYS } from "./types/domain.ts";
import { canUserAccessWorkspace } from "./workspaces.ts";

export type PublicSigningLinkRecord = {
  createdAt: number;
  createdBy: string;
  expiresAt: string | null;
  folderId: string | null;
  id: string;
  isActive: boolean;
  maxSubmissions: number | null;
  slug: string;
  submissionsCount: number;
  templateId: string;
};

export type PublicLinkPageData =
  | { state: "not_found" }
  | {
      state: "active" | "expired" | "inactive" | "limit_reached";
      slug: string;
      templateName: string;
    };

export class PublicLinkError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "PublicLinkError";
    this.statusCode = statusCode;
  }
}

export const upsertPublicLinkSchema = z.object({
  expiresAt: z.string().trim().nullable().optional(),
  folderId: z.string().trim().min(1).nullable().optional(),
  isActive: z.boolean().default(true),
  maxSubmissions: z.number().int().positive().max(100_000).nullable().optional(),
});

export const publicLinkSubmissionSchema = z.object({
  email: emailSchema,
  name: nameSchema,
  phone: z
    .string()
    .trim()
    .max(32)
    .nullable()
    .optional()
    .transform((v) => (!v ? null : v))
    .refine((v) => v === null || isValidBrazilPhone(v), {
      message: "Informe um número de WhatsApp válido com DDD.",
    })
    .transform((v) => (v === null ? null : normalizeBrazilPhone(v))),
  taxId: z
    .string()
    .trim()
    .min(1, "Informe seu CPF ou CNPJ.")
    .max(32)
    .refine((v) => isValidTaxId(v), {
      message: "Informe um CPF ou CNPJ válido.",
    })
    .transform((v) => normalizeTaxId(v)!),
});

type PublicLinkRow = {
  createdAt: number;
  createdBy: string;
  expiresAt: Date | string | null;
  folderId: string | null;
  id: string;
  isActive: boolean;
  maxSubmissions: number | null;
  slug: string;
  submissionsCount: number;
  templateId: string;
};

function mapRow(row: PublicLinkRow): PublicSigningLinkRecord {
  return {
    createdAt: Number(row.createdAt),
    createdBy: row.createdBy,
    expiresAt: row.expiresAt ? new Date(row.expiresAt).toISOString() : null,
    folderId: row.folderId,
    id: row.id,
    isActive: Boolean(row.isActive),
    maxSubmissions:
      row.maxSubmissions !== null ? Number(row.maxSubmissions) : null,
    slug: row.slug,
    submissionsCount: Number(row.submissionsCount),
    templateId: row.templateId,
  };
}

function generateSlug(templateName: string): string {
  const base = templateName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const suffix = randomBytes(4).toString("hex");
  return base ? `${base}-${suffix}` : `doc-${suffix}`;
}

function parseExpirationDate(raw: string | null | undefined): Date | null {
  if (!raw || !raw.trim()) {
    return null;
  }

  const trimmed = raw.trim();
  const brMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (brMatch) {
    const iso = `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}T23:59:59-03:00`;
    const date = new Date(iso);
    if (!Number.isNaN(date.getTime())) {
      return date;
    }
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new PublicLinkError(
      "Data de expiração inválida. Use o formato DD/MM/AAAA.",
      400,
    );
  }

  return parsed;
}

export async function getPublicLinkForTemplate(
  userId: string,
  templateId: string,
  database: DbExecutor = getDb(),
): Promise<PublicSigningLinkRecord | null> {
  const template = await queryOne<{ id: string; workspaceId: string | null }>(
    database,
    `SELECT id, workspace_id AS "workspaceId" FROM templates WHERE id = $1 AND user_id = $2`,
    [templateId, userId],
  );

  if (!template) {
    throw new PublicLinkError("Modelo não encontrado.", 404);
  }

  if (!(await canUserAccessWorkspace(userId, template.workspaceId, database))) {
    throw new PublicLinkError(
      "Você não tem permissão para acessar modelos deste departamento.",
      403,
    );
  }

  const row = await queryOne<PublicLinkRow>(
    database,
    `
      SELECT
        id,
        template_id AS "templateId",
        slug,
        is_active AS "isActive",
        max_submissions AS "maxSubmissions",
        submissions_count AS "submissionsCount",
        expires_at AS "expiresAt",
        folder_id AS "folderId",
        created_by AS "createdBy",
        created_at AS "createdAt"
      FROM public_signing_links
      WHERE template_id = $1
      ORDER BY created_at DESC
      LIMIT 1
    `,
    [templateId],
  );

  return row ? mapRow(row) : null;
}

export async function upsertPublicLinkForTemplate(
  userId: string,
  templateId: string,
  input: unknown,
  database: DbExecutor = getDb(),
): Promise<PublicSigningLinkRecord> {
  const parsed = upsertPublicLinkSchema.parse(input);
  const template = await queryOne<{
    id: string;
    name: string;
    roles: unknown;
    workspaceId: string | null;
  }>(
    database,
    `SELECT id, name, roles, workspace_id AS "workspaceId" FROM templates WHERE id = $1 AND user_id = $2`,
    [templateId, userId],
  );

  if (!template) {
    throw new PublicLinkError("Modelo não encontrado.", 404);
  }

  if (!(await canUserAccessWorkspace(userId, template.workspaceId, database))) {
    throw new PublicLinkError(
      "Você não tem permissão para gerenciar links públicos deste departamento.",
      403,
    );
  }

  if (Array.isArray(template.roles) && template.roles.length !== 1) {
    throw new PublicLinkError(
      "Links públicos estão disponíveis apenas para modelos com 1 signatário.",
      400,
    );
  }

  const expiresAt = parseExpirationDate(parsed.expiresAt);
  const existing = await getPublicLinkForTemplate(userId, templateId, database);

  if (existing) {
    await database.query(
      `
        UPDATE public_signing_links
        SET
          is_active = $1,
          max_submissions = $2,
          expires_at = $3,
          folder_id = $4
        WHERE id = $5
      `,
      [
        parsed.isActive,
        parsed.maxSubmissions ?? null,
        expiresAt,
        parsed.folderId ?? null,
        existing.id,
      ],
    );

    return {
      ...existing,
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
      folderId: parsed.folderId ?? null,
      isActive: parsed.isActive,
      maxSubmissions: parsed.maxSubmissions ?? null,
    };
  }

  const id = randomUUID();
  const slug = generateSlug(template.name);
  const createdAt = Math.floor(Date.now() / 1000);

  await database.query(
    `
      INSERT INTO public_signing_links (
        id, template_id, slug, is_active, max_submissions, submissions_count,
        expires_at, folder_id, created_by, created_at, workspace_id
      ) VALUES ($1, $2, $3, $4, $5, 0, $6, $7, $8, $9, $10)
    `,
    [
      id,
      templateId,
      slug,
      parsed.isActive,
      parsed.maxSubmissions ?? null,
      expiresAt,
      parsed.folderId ?? null,
      userId,
      createdAt,
      template.workspaceId,
    ],
  );

  return {
    createdAt,
    createdBy: userId,
    expiresAt: expiresAt ? expiresAt.toISOString() : null,
    folderId: parsed.folderId ?? null,
    id,
    isActive: parsed.isActive,
    maxSubmissions: parsed.maxSubmissions ?? null,
    slug,
    submissionsCount: 0,
    templateId,
  };
}

export async function getPublicLinkPageData(
  slug: string,
  database: DbExecutor = getDb(),
): Promise<PublicLinkPageData> {
  const row = await queryOne<PublicLinkRow & { templateName: string }>(
    database,
    `
      SELECT
        l.id,
        l.template_id AS "templateId",
        l.slug,
        l.is_active AS "isActive",
        l.max_submissions AS "maxSubmissions",
        l.submissions_count AS "submissionsCount",
        l.expires_at AS "expiresAt",
        l.folder_id AS "folderId",
        l.created_by AS "createdBy",
        l.created_at AS "createdAt",
        t.name AS "templateName"
      FROM public_signing_links l
      JOIN templates t ON t.id = l.template_id
      WHERE l.slug = $1
      LIMIT 1
    `,
    [slug],
  );

  if (!row) {
    return { state: "not_found" };
  }

  if (!row.isActive) {
    return {
      slug: row.slug,
      state: "inactive",
      templateName: row.templateName,
    };
  }

  if (row.expiresAt && new Date(row.expiresAt).getTime() <= Date.now()) {
    return {
      slug: row.slug,
      state: "expired",
      templateName: row.templateName,
    };
  }

  if (
    row.maxSubmissions !== null &&
    Number(row.submissionsCount) >= Number(row.maxSubmissions)
  ) {
    return {
      slug: row.slug,
      state: "limit_reached",
      templateName: row.templateName,
    };
  }

  return {
    slug: row.slug,
    state: "active",
    templateName: row.templateName,
  };
}

export async function submitPublicLinkBySlug(
  slug: string,
  input: unknown,
  {
    database = getDb(),
    ipAddress = null,
    userAgent = null,
  }: {
    database?: DbPool;
    ipAddress?: string | null;
    userAgent?: string | null;
  } = {},
): Promise<{ envelopeId: string; redirectUrl: string }> {
  const parsed = publicLinkSubmissionSchema.parse(input);

  // Atomically verify active/not-expired/below-limit and reserve a submission slot.
  const claimed = await queryOne<
    PublicLinkRow & { templateName: string; workspaceId: string | null }
  >(
    database,
    `
      UPDATE public_signing_links l
      SET submissions_count = l.submissions_count + 1
      FROM templates t
      WHERE l.slug = $1
        AND t.id = l.template_id
        AND l.is_active = true
        AND (l.expires_at IS NULL OR l.expires_at > now())
        AND (l.max_submissions IS NULL OR l.submissions_count < l.max_submissions)
      RETURNING
        l.id,
        l.template_id AS "templateId",
        l.slug,
        l.is_active AS "isActive",
        l.max_submissions AS "maxSubmissions",
        l.submissions_count AS "submissionsCount",
        l.expires_at AS "expiresAt",
        l.folder_id AS "folderId",
        l.created_by AS "createdBy",
        l.created_at AS "createdAt",
        t.name AS "templateName",
        COALESCE(l.workspace_id, t.workspace_id) AS "workspaceId"
    `,
    [slug],
  );

  if (!claimed) {
    throw new PublicLinkError(
      "Este link público não está mais disponível (inativo, expirado ou limite atingido).",
      410,
    );
  }

  try {
    const draft = await createDraftFromTemplate(
      claimed.createdBy,
      claimed.templateId,
      {
        signers: [
          {
            email: parsed.email,
            name: parsed.name,
          },
        ],
        title: `${claimed.templateName} - ${parsed.name}`.slice(0, 160),
      },
      { database, skipWorkspaceCheck: true },
    );

    const now = Math.floor(Date.now() / 1000);
    const expiresAt = deadlineFromDays(now, DEFAULT_ENVELOPE_DEADLINE_DAYS);
    const signerRow = await queryOne<{ id: string }>(
      database,
      `
        SELECT id FROM signers
        WHERE envelope_id = $1 AND role IN ('signer', 'approver', 'witness')
        ORDER BY sign_order ASC
        LIMIT 1
      `,
      [draft.envelopeId],
    );

    if (!signerRow) {
      throw new PublicLinkError(
        "Não foi possível preparar o signatário para este documento.",
        500,
      );
    }

    const issuedLink = await issueSigningLink({
      expiresInSeconds: Math.max(60, expiresAt - now),
      issuedAt: now,
    });

    await withTransaction(async (tx) => {
      await tx.query(
        `
          UPDATE envelopes
          SET
            status = 'sent',
            sent_at = $1,
            updated_at = $1,
            expires_at = $2,
            public_link_id = $3,
            folder_id = COALESCE($4, folder_id),
            workspace_id = COALESCE($5, workspace_id)
          WHERE id = $6
        `,
        [
          now,
          expiresAt,
          claimed.id,
          claimed.folderId,
          claimed.workspaceId,
          draft.envelopeId,
        ],
      );

      await tx.query(
        `
          UPDATE signers
          SET
            status = 'notified',
            tax_id = $1,
            phone = $2,
            signing_token_hash = $3,
            signing_token_expires_at = $4,
            turn_started_at = $5,
            last_notified_at = $5,
            updated_at = $5
          WHERE id = $6 AND envelope_id = $7
        `,
        [
          parsed.taxId,
          parsed.phone ?? null,
          issuedLink.tokenHash,
          issuedLink.exp,
          now,
          signerRow.id,
          draft.envelopeId,
        ],
      );

      await recordAuditEvent(
        {
          actorEmail: parsed.email,
          actorType: "system",
          createdAt: now,
          envelopeId: draft.envelopeId,
          event: "sent",
          ipAddress,
          metadata: {
            publicLinkId: claimed.id,
            publicLinkSlug: claimed.slug,
            signerId: signerRow.id,
          },
          userAgent,
        },
        tx,
      );
    }, database);

    return {
      envelopeId: draft.envelopeId,
      redirectUrl: `/sign/${encodeURIComponent(issuedLink.token)}`,
    };
  } catch (error) {
    // Roll back the reserved submission count if envelope creation fails.
    await database
      .query(
        `UPDATE public_signing_links SET submissions_count = GREATEST(0, submissions_count - 1) WHERE id = $1`,
        [claimed.id],
      )
      .catch(() => undefined);

    throw error;
  }
}
