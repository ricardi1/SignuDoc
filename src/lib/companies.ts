import { randomUUID } from "node:crypto";
import { z } from "zod";

import { isAdminUser } from "./auth/admin.ts";
import {
  type DbExecutor,
  getDb,
  queryMany,
  queryOne,
} from "./db/connection.ts";
import { isMissingSchemaError } from "./settings.ts";

export const DEFAULT_COMPANY_ID = "cmp_default";
export const DEFAULT_COMPANY_SLUG = "default";

export type CompanyRecord = {
  active: boolean;
  cnpj: string | null;
  createdAt: number;
  externalCode: string | null;
  id: string;
  logoUrl: string | null;
  name: string;
  senderName: string | null;
  slug: string;
  updatedAt: number;
};

export function normalizeCnpjDigits(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  return digits.length === 14 ? digits : raw.trim() || null;
}

/**
 * Formats a 14-digit CNPJ as `00.000.000/0001-00`. Returns `null` if empty.
 */
export function formatCnpjDisplay(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 14) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
  }
  return trimmed;
}

const companySlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "O slug da empresa deve ter pelo menos 2 caracteres.")
  .max(64, "O slug da empresa pode ter no máximo 64 caracteres.")
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "O slug deve conter apenas letras minúsculas, números e hífens.",
  );

export const createCompanySchema = z.object({
  active: z.boolean().optional().default(true),
  cnpj: z.string().trim().max(24).nullable().optional(),
  externalCode: z.string().trim().max(40).nullable().optional(),
  logoUrl: z.string().trim().max(500).nullable().optional(),
  name: z
    .string()
    .trim()
    .min(2, "Informe o nome da empresa.")
    .max(120, "O nome da empresa pode ter no máximo 120 caracteres."),
  senderName: z.string().trim().max(120).nullable().optional(),
  slug: companySlugSchema,
});

export const updateCompanySchema = z.object({
  active: z.boolean().optional(),
  cnpj: z.string().trim().max(24).nullable().optional(),
  externalCode: z.string().trim().max(40).nullable().optional(),
  logoUrl: z.string().trim().max(500).nullable().optional(),
  name: z.string().trim().min(2).max(120).optional(),
  senderName: z.string().trim().max(120).nullable().optional(),
  slug: companySlugSchema.optional(),
});

type CompanyRow = {
  active: boolean;
  cnpj: string | null;
  createdAt: number | string;
  externalCode: string | null;
  id: string;
  logoUrl: string | null;
  name: string;
  senderName: string | null;
  slug: string;
  updatedAt: number | string;
};

function mapCompanyRow(row: CompanyRow): CompanyRecord {
  return {
    active: Boolean(row.active),
    cnpj: row.cnpj?.trim() || null,
    createdAt: Number(row.createdAt),
    externalCode: row.externalCode?.trim() || null,
    id: row.id,
    logoUrl: row.logoUrl?.trim() || null,
    name: row.name,
    senderName: row.senderName?.trim() || null,
    slug: row.slug,
    updatedAt: Number(row.updatedAt),
  };
}

export async function ensureDefaultCompany(
  database: DbExecutor = getDb(),
): Promise<CompanyRecord> {
  const existing = await queryOne<CompanyRow>(
    database,
    `
      SELECT
        id, slug, name, cnpj,
        external_code AS "externalCode",
        logo_url AS "logoUrl",
        sender_name AS "senderName",
        active,
        created_at AS "createdAt",
        updated_at AS "updatedAt"
      FROM public.companies
      WHERE slug = $1
      LIMIT 1
    `,
    [DEFAULT_COMPANY_SLUG],
  );
  if (existing) {
    return mapCompanyRow(existing);
  }

  const now = Math.floor(Date.now() / 1000);
  const created = await queryOne<CompanyRow>(
    database,
    `
      INSERT INTO public.companies (id, slug, name, active, created_at, updated_at)
      VALUES ($1, $2, 'Empresa Principal', true, $3, $3)
      ON CONFLICT (slug) DO UPDATE SET name = public.companies.name
      RETURNING
        id, slug, name, cnpj,
        external_code AS "externalCode",
        logo_url AS "logoUrl",
        sender_name AS "senderName",
        active,
        created_at AS "createdAt",
        updated_at AS "updatedAt"
    `,
    [DEFAULT_COMPANY_ID, DEFAULT_COMPANY_SLUG, now],
  );

  if (!created) {
    throw new Error("Não foi possível inicializar a empresa padrão.");
  }
  return mapCompanyRow(created);
}

export async function getCompanyById(
  companyId: string,
  database: DbExecutor = getDb(),
): Promise<CompanyRecord | null> {
  try {
    const row = await queryOne<CompanyRow>(
      database,
      `
        SELECT
          id, slug, name, cnpj,
          external_code AS "externalCode",
          logo_url AS "logoUrl",
          sender_name AS "senderName",
          active,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM public.companies
        WHERE id = $1
        LIMIT 1
      `,
      [companyId],
    );
    return row ? mapCompanyRow(row) : null;
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return null;
    }
    throw error;
  }
}

export async function getCompanyBySlug(
  slug: string,
  database: DbExecutor = getDb(),
): Promise<CompanyRecord | null> {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return null;
  try {
    const row = await queryOne<CompanyRow>(
      database,
      `
        SELECT
          id, slug, name, cnpj,
          external_code AS "externalCode",
          logo_url AS "logoUrl",
          sender_name AS "senderName",
          active,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM public.companies
        WHERE slug = $1
        LIMIT 1
      `,
      [normalized],
    );
    return row ? mapCompanyRow(row) : null;
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return null;
    }
    throw error;
  }
}

export async function getCompanyForWorkspace(
  workspaceId: string | null | undefined,
  database: DbExecutor = getDb(),
): Promise<CompanyRecord | null> {
  if (!workspaceId) return null;
  try {
    const row = await queryOne<CompanyRow>(
      database,
      `
        SELECT
          c.id, c.slug, c.name, c.cnpj,
          c.external_code AS "externalCode",
          c.logo_url AS "logoUrl",
          c.sender_name AS "senderName",
          c.active,
          c.created_at AS "createdAt",
          c.updated_at AS "updatedAt"
        FROM public.workspaces w
        JOIN public.companies c ON c.id = w.company_id
        WHERE w.id = $1
        LIMIT 1
      `,
      [workspaceId],
    );
    return row ? mapCompanyRow(row) : null;
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return null;
    }
    throw error;
  }
}

export async function isCompanyAdmin(
  userId: string,
  companyId: string,
  database: DbExecutor = getDb(),
): Promise<boolean> {
  if (await isAdminUser(userId, database)) {
    return true;
  }
  try {
    const row = await queryOne<{ role: string }>(
      database,
      `
        SELECT role
        FROM public.company_members
        WHERE company_id = $1 AND user_id = $2
        LIMIT 1
      `,
      [companyId, userId],
    );
    return row?.role === "company_admin";
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return false;
    }
    throw error;
  }
}

export async function listCompaniesForUser(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<CompanyRecord[]> {
  try {
    const globalAdmin = await isAdminUser(userId, database);
    const rows = globalAdmin
      ? await queryMany<CompanyRow>(
          database,
          `
            SELECT
              id, slug, name, cnpj,
              external_code AS "externalCode",
              logo_url AS "logoUrl",
              sender_name AS "senderName",
              active,
              created_at AS "createdAt",
              updated_at AS "updatedAt"
            FROM public.companies
            ORDER BY (slug = 'default') DESC, name ASC
          `,
        )
      : await queryMany<CompanyRow>(
          database,
          `
            SELECT DISTINCT
              c.id, c.slug, c.name, c.cnpj,
              c.external_code AS "externalCode",
              c.logo_url AS "logoUrl",
              c.sender_name AS "senderName",
              c.active,
              c.created_at AS "createdAt",
              c.updated_at AS "updatedAt"
            FROM public.companies c
            LEFT JOIN public.company_members cm
              ON cm.company_id = c.id AND cm.user_id = $1
            LEFT JOIN public.workspaces w
              ON w.company_id = c.id
            LEFT JOIN public.workspace_members wm
              ON wm.workspace_id = w.id AND wm.user_id = $1
            WHERE cm.user_id IS NOT NULL OR wm.user_id IS NOT NULL
            ORDER BY c.name ASC
          `,
          [userId],
        );
    return rows.map(mapCompanyRow);
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return [];
    }
    throw error;
  }
}

export async function createCompany(
  input: z.infer<typeof createCompanySchema>,
  database: DbExecutor = getDb(),
): Promise<CompanyRecord> {
  const now = Math.floor(Date.now() / 1000);
  const id = `cmp_${randomUUID()}`;
  const created = await queryOne<CompanyRow>(
    database,
    `
      INSERT INTO public.companies (
        id, slug, name, cnpj, external_code, logo_url, sender_name, active, created_at, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
      RETURNING
        id, slug, name, cnpj,
        external_code AS "externalCode",
        logo_url AS "logoUrl",
        sender_name AS "senderName",
        active,
        created_at AS "createdAt",
        updated_at AS "updatedAt"
    `,
    [
      id,
      input.slug,
      input.name,
      normalizeCnpjDigits(input.cnpj),
      input.externalCode?.trim() || null,
      input.logoUrl?.trim() || null,
      input.senderName?.trim() || null,
      input.active,
      now,
    ],
  );
  if (!created) {
    throw new Error("Não foi possível criar a empresa.");
  }
  return mapCompanyRow(created);
}

export async function updateCompany(
  companyId: string,
  input: z.infer<typeof updateCompanySchema>,
  database: DbExecutor = getDb(),
): Promise<CompanyRecord | null> {
  const existing = await getCompanyById(companyId, database);
  if (!existing) return null;

  const now = Math.floor(Date.now() / 1000);
  const updated = await queryOne<CompanyRow>(
    database,
    `
      UPDATE public.companies
      SET
        slug = $1,
        name = $2,
        cnpj = $3,
        external_code = $4,
        logo_url = $5,
        sender_name = $6,
        active = $7,
        updated_at = $8
      WHERE id = $9
      RETURNING
        id, slug, name, cnpj,
        external_code AS "externalCode",
        logo_url AS "logoUrl",
        sender_name AS "senderName",
        active,
        created_at AS "createdAt",
        updated_at AS "updatedAt"
    `,
    [
      input.slug ?? existing.slug,
      input.name ?? existing.name,
      input.cnpj !== undefined ? normalizeCnpjDigits(input.cnpj) : existing.cnpj,
      input.externalCode !== undefined
        ? input.externalCode?.trim() || null
        : existing.externalCode,
      input.logoUrl !== undefined
        ? input.logoUrl?.trim() || null
        : existing.logoUrl,
      input.senderName !== undefined
        ? input.senderName?.trim() || null
        : existing.senderName,
      input.active ?? existing.active,
      now,
      companyId,
    ],
  );
  return updated ? mapCompanyRow(updated) : null;
}
