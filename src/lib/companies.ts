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
  replyToEmail: string | null;
  senderEmail: string | null;
  senderName: string | null;
  slug: string;
  updatedAt: number;
};

export type CompanyWithStats = CompanyRecord & {
  activeDepartmentCount: number;
  departmentCount: number;
  envelopeCount: number;
};

export type CompanyDepartmentRecord = {
  active: boolean;
  companyId: string;
  createdAt: number;
  defaultExpirationDays: number | null;
  defaultMaxReminders: number;
  defaultReminderIntervalDays: number;
  envelopeCount: number;
  id: string;
  name: string;
  slug: string;
};

export type WorkspaceDeliveryDefaults = {
  defaultExpirationDays: number | null;
  defaultMaxReminders: number;
  defaultReminderIntervalDays: number;
};

export class CompanyMutationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "CompanyMutationError";
    this.statusCode = statusCode;
  }
}

export function slugifyPortugueseName(name: string, fallback = "item"): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 52);
  return base.length >= 2 ? base : fallback;
}

export function normalizeCnpjDigits(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length > 0 ? digits : null;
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

const emptyStringToNull = (val: unknown) => {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return val;
};

const emptyStringToUndefined = (val: unknown) => {
  if (val === undefined || val === null) return undefined;
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return val;
};

const optionalCnpjSchema = z.preprocess(
  emptyStringToNull,
  z
    .string()
    .trim()
    .max(32, "CNPJ muito longo.")
    .nullable()
    .optional()
    .refine((val) => {
      if (!val) return true;
      const digits = val.replace(/\D/g, "");
      if (digits.length === 0) return true;
      if (digits.length !== 14) return false;
      if (/^(\d)\1{13}$/.test(digits)) return false;
      return true;
    }, "Informe um CNPJ válido com 14 dígitos ou deixe em branco."),
);

const optionalLogoUrlSchema = z.preprocess(
  emptyStringToNull,
  z
    .string()
    .trim()
    .max(
      1_500_000,
      "O arquivo de logotipo é muito grande (máximo ~1 MB).",
    )
    .nullable()
    .optional()
    .refine((val) => {
      if (!val) return true;
      return (
        val.startsWith("https://") ||
        val.startsWith("http://") ||
        val.startsWith("/") ||
        /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/i.test(val)
      );
    }, "Informe uma URL válida (https://...) ou envie uma imagem PNG, JPG, WebP ou SVG."),
);

const optionalShortTextSchema = (maxLen: number) =>
  z.preprocess(
    emptyStringToNull,
    z.string().trim().max(maxLen).nullable().optional(),
  );

const optionalEmailSchema = z.preprocess(
  emptyStringToNull,
  z
    .string()
    .trim()
    .toLowerCase()
    .max(255, "O e-mail pode ter no máximo 255 caracteres.")
    .email("Informe um endereço de e-mail válido.")
    .nullable()
    .optional(),
);

const companySlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "O identificador deve ter pelo menos 2 caracteres.")
  .max(64, "O identificador pode ter no máximo 64 caracteres.")
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Use apenas letras minúsculas, números e hífens.",
  );

export const createCompanySchema = z.object({
  active: z.boolean().optional().default(true),
  cnpj: optionalCnpjSchema,
  externalCode: optionalShortTextSchema(40),
  initialDepartments: z
    .array(z.string().trim().min(2).max(80))
    .max(20)
    .optional(),
  logoUrl: optionalLogoUrlSchema,
  name: z
    .string()
    .trim()
    .min(2, "Informe o nome da empresa (mínimo 2 caracteres).")
    .max(120, "O nome da empresa pode ter no máximo 120 caracteres."),
  replyToEmail: optionalEmailSchema,
  senderEmail: optionalEmailSchema,
  senderName: optionalShortTextSchema(120),
  slug: z.preprocess(emptyStringToUndefined, companySlugSchema.optional()),
});

export const updateCompanySchema = z.object({
  active: z.boolean().optional(),
  cnpj: optionalCnpjSchema,
  externalCode: optionalShortTextSchema(40),
  logoUrl: optionalLogoUrlSchema,
  name: z
    .string()
    .trim()
    .min(2, "Informe o nome da empresa (mínimo 2 caracteres).")
    .max(120, "O nome da empresa pode ter no máximo 120 caracteres.")
    .optional(),
  replyToEmail: optionalEmailSchema,
  senderEmail: optionalEmailSchema,
  senderName: optionalShortTextSchema(120),
  slug: z.preprocess(emptyStringToUndefined, companySlugSchema.optional()),
});

export const createDepartmentSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Informe o nome do departamento (mínimo 2 caracteres).")
    .max(80, "O nome do departamento pode ter no máximo 80 caracteres."),
});

export const updateDepartmentSchema = z
  .object({
    active: z.boolean().optional(),
    defaultExpirationDays: z.number().int().min(1).max(365).nullable().optional(),
    defaultMaxReminders: z.number().int().min(1).max(20).optional(),
    defaultReminderIntervalDays: z.number().int().min(0).max(30).optional(),
    name: z
      .string()
      .trim()
      .min(2, "Informe o nome do departamento (mínimo 2 caracteres).")
      .max(80, "O nome do departamento pode ter no máximo 80 caracteres.")
      .optional(),
  })
  .refine(
    (v) =>
      v.active !== undefined ||
      v.name !== undefined ||
      v.defaultExpirationDays !== undefined ||
      v.defaultReminderIntervalDays !== undefined ||
      v.defaultMaxReminders !== undefined,
    {
      message: "Informe pelo menos um campo para atualizar o departamento.",
    },
  );

type CompanyRow = {
  active: boolean;
  cnpj: string | null;
  createdAt: number | string;
  externalCode: string | null;
  id: string;
  logoUrl: string | null;
  name: string;
  replyToEmail?: string | null;
  senderEmail?: string | null;
  senderName: string | null;
  slug: string;
  updatedAt: number | string;
};

type CompanyStatsRow = CompanyRow & {
  activeDepartmentCount: number | string;
  departmentCount: number | string;
  envelopeCount: number | string;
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
    replyToEmail: row.replyToEmail?.trim().toLowerCase() || null,
    senderEmail: row.senderEmail?.trim().toLowerCase() || null,
    senderName: row.senderName?.trim() || null,
    slug: row.slug,
    updatedAt: Number(row.updatedAt),
  };
}

function mapCompanyStatsRow(row: CompanyStatsRow): CompanyWithStats {
  return {
    ...mapCompanyRow(row),
    activeDepartmentCount: Number(row.activeDepartmentCount) || 0,
    departmentCount: Number(row.departmentCount) || 0,
    envelopeCount: Number(row.envelopeCount) || 0,
  };
}

async function generateUniqueCompanySlug(
  name: string,
  preferredSlug: string | undefined,
  database: DbExecutor,
): Promise<string> {
  const base = preferredSlug?.trim()
    ? preferredSlug.trim().toLowerCase()
    : slugifyPortugueseName(name, "empresa");

  let candidate = base;
  for (let suffix = 2; suffix <= 100; suffix += 1) {
    const taken = await queryOne<{ id: string }>(
      database,
      `SELECT id FROM public.companies WHERE slug = $1 LIMIT 1`,
      [candidate],
    );
    if (!taken) {
      return candidate;
    }
    candidate = `${base.slice(0, 56)}-${suffix}`;
  }
  return `${base.slice(0, 48)}-${randomUUID().slice(0, 8)}`;
}

async function generateUniqueDepartmentSlug(
  companyId: string,
  name: string,
  database: DbExecutor,
): Promise<string> {
  const base = slugifyPortugueseName(name, "departamento");
  let candidate = base;
  for (let suffix = 2; suffix <= 100; suffix += 1) {
    const taken = await queryOne<{ id: string }>(
      database,
      `SELECT id FROM public.workspaces WHERE company_id = $1 AND slug = $2 LIMIT 1`,
      [companyId, candidate],
    );
    if (!taken) {
      return candidate;
    }
    candidate = `${base.slice(0, 56)}-${suffix}`;
  }
  return `${base.slice(0, 48)}-${randomUUID().slice(0, 8)}`;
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
        sender_email AS "senderEmail",
        reply_to_email AS "replyToEmail",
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
        sender_email AS "senderEmail",
        reply_to_email AS "replyToEmail",
        active,
        created_at AS "createdAt",
        updated_at AS "updatedAt"
    `,
    [DEFAULT_COMPANY_ID, DEFAULT_COMPANY_SLUG, now],
  );

  if (!created) {
    throw new CompanyMutationError(
      "Não foi possível inicializar a empresa padrão.",
      500,
    );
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
          sender_email AS "senderEmail",
          reply_to_email AS "replyToEmail",
          active,
          created_at AS "createdAt",
          updated_at AS "updatedAt"
        FROM public.companies
        WHERE id = $1 OR slug = $1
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
          sender_email AS "senderEmail",
          reply_to_email AS "replyToEmail",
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
          c.sender_email AS "senderEmail",
          c.reply_to_email AS "replyToEmail",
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
        SELECT cm.role
        FROM public.company_members cm
        JOIN public.companies c ON c.id = cm.company_id
        WHERE (cm.company_id = $1 OR c.slug = $1) AND cm.user_id = $2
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

export async function isAnyCompanyAdmin(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<boolean> {
  if (await isAdminUser(userId, database)) {
    return true;
  }
  try {
    const row = await queryOne<{ companyId: string }>(
      database,
      `
        SELECT company_id AS "companyId"
        FROM public.company_members
        WHERE user_id = $1 AND role = 'company_admin'
        LIMIT 1
      `,
      [userId],
    );
    return Boolean(row);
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
  const withStats = await listCompaniesWithStatsForUser(userId, database);
  return withStats;
}

export async function listCompaniesWithStatsForUser(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<CompanyWithStats[]> {
  try {
    const globalAdmin = await isAdminUser(userId, database);
    const rows = globalAdmin
      ? await queryMany<CompanyStatsRow>(
          database,
          `
            SELECT
              c.id, c.slug, c.name, c.cnpj,
              c.external_code AS "externalCode",
              c.logo_url AS "logoUrl",
              c.sender_name AS "senderName",
              c.sender_email AS "senderEmail",
              c.reply_to_email AS "replyToEmail",
              c.active,
              c.created_at AS "createdAt",
              c.updated_at AS "updatedAt",
              (
                SELECT COUNT(*)::int
                FROM public.workspaces w
                WHERE w.company_id = c.id AND COALESCE(w.active, true) = true
              ) AS "activeDepartmentCount",
              (
                SELECT COUNT(*)::int
                FROM public.workspaces w
                WHERE w.company_id = c.id
              ) AS "departmentCount",
              (
                SELECT COUNT(*)::int
                FROM public.envelopes e
                JOIN public.workspaces w ON w.id = e.workspace_id
                WHERE w.company_id = c.id
              ) AS "envelopeCount"
            FROM public.companies c
            ORDER BY (c.slug = 'default') DESC, lower(c.name) ASC
          `,
        )
      : await queryMany<CompanyStatsRow>(
          database,
          `
            SELECT DISTINCT
              c.id, c.slug, c.name, c.cnpj,
              c.external_code AS "externalCode",
              c.logo_url AS "logoUrl",
              c.sender_name AS "senderName",
              c.sender_email AS "senderEmail",
              c.reply_to_email AS "replyToEmail",
              c.active,
              c.created_at AS "createdAt",
              c.updated_at AS "updatedAt",
              (
                SELECT COUNT(*)::int
                FROM public.workspaces w2
                WHERE w2.company_id = c.id AND COALESCE(w2.active, true) = true
              ) AS "activeDepartmentCount",
              (
                SELECT COUNT(*)::int
                FROM public.workspaces w2
                WHERE w2.company_id = c.id
              ) AS "departmentCount",
              (
                SELECT COUNT(*)::int
                FROM public.envelopes e
                JOIN public.workspaces w2 ON w2.id = e.workspace_id
                WHERE w2.company_id = c.id
              ) AS "envelopeCount"
            FROM public.companies c
            LEFT JOIN public.company_members cm
              ON cm.company_id = c.id AND cm.user_id = $1
            LEFT JOIN public.workspaces w
              ON w.company_id = c.id
            LEFT JOIN public.workspace_members wm
              ON wm.workspace_id = w.id AND wm.user_id = $1
            WHERE cm.user_id IS NOT NULL OR wm.user_id IS NOT NULL
            ORDER BY lower(c.name) ASC
          `,
          [userId],
        );

    return rows.map(mapCompanyStatsRow);
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return [];
    }
    throw error;
  }
}

export async function getWorkspaceDeliveryDefaults(
  workspaceId: string | null | undefined,
  database: DbExecutor = getDb(),
): Promise<WorkspaceDeliveryDefaults> {
  if (!workspaceId) {
    return {
      defaultExpirationDays: null,
      defaultMaxReminders: 3,
      defaultReminderIntervalDays: 0,
    };
  }
  try {
    const row = await queryOne<{
      defaultExpirationDays: number | null;
      defaultMaxReminders: number | null;
      defaultReminderIntervalDays: number | null;
    }>(
      database,
      `
        SELECT
          default_expiration_days AS "defaultExpirationDays",
          COALESCE(default_reminder_interval_days, 0) AS "defaultReminderIntervalDays",
          COALESCE(default_max_reminders, 3) AS "defaultMaxReminders"
        FROM public.workspaces
        WHERE id = $1
        LIMIT 1
      `,
      [workspaceId],
    );
    return {
      defaultExpirationDays: row?.defaultExpirationDays ?? null,
      defaultMaxReminders: row?.defaultMaxReminders ?? 3,
      defaultReminderIntervalDays: row?.defaultReminderIntervalDays ?? 0,
    };
  } catch {
    return {
      defaultExpirationDays: null,
      defaultMaxReminders: 3,
      defaultReminderIntervalDays: 0,
    };
  }
}

export async function listCompanyDepartments(
  companyId: string,
  database: DbExecutor = getDb(),
): Promise<CompanyDepartmentRecord[]> {
  try {
    const rows = await queryMany<{
      active: boolean;
      companyId: string;
      createdAt: number | string;
      defaultExpirationDays: number | null;
      defaultMaxReminders: number | null;
      defaultReminderIntervalDays: number | null;
      envelopeCount: number | string;
      id: string;
      name: string;
      slug: string;
    }>(
      database,
      `
        SELECT
          w.id,
          w.company_id AS "companyId",
          w.name,
          w.slug,
          COALESCE(w.active, true) AS active,
          w.default_expiration_days AS "defaultExpirationDays",
          COALESCE(w.default_reminder_interval_days, 0) AS "defaultReminderIntervalDays",
          COALESCE(w.default_max_reminders, 3) AS "defaultMaxReminders",
          w.created_at AS "createdAt",
          (
            SELECT COUNT(*)::int
            FROM public.envelopes e
            WHERE e.workspace_id = w.id
          ) AS "envelopeCount"
        FROM public.workspaces w
        WHERE w.company_id = $1
        ORDER BY COALESCE(w.active, true) DESC, lower(w.name) ASC
      `,
      [companyId],
    );

    return rows.map((row) => ({
      active: Boolean(row.active),
      companyId: row.companyId,
      createdAt: Number(row.createdAt),
      defaultExpirationDays: row.defaultExpirationDays ?? null,
      defaultMaxReminders: Number(row.defaultMaxReminders) || 3,
      defaultReminderIntervalDays: Number(row.defaultReminderIntervalDays) || 0,
      envelopeCount: Number(row.envelopeCount) || 0,
      id: row.id,
      name: row.name,
      slug: row.slug,
    }));
  } catch (error) {
    if (!isMissingSchemaError(error)) {
      throw error;
    }

    // Fallback retrocompatível caso as colunas de padrões da Entrega 4 ainda não existam
    const fallbackRows = await queryMany<{
      active: boolean;
      companyId: string;
      createdAt: number | string;
      envelopeCount: number | string;
      id: string;
      name: string;
      slug: string;
    }>(
      database,
      `
        SELECT
          w.id,
          w.company_id AS "companyId",
          w.name,
          w.slug,
          COALESCE(w.active, true) AS active,
          w.created_at AS "createdAt",
          (
            SELECT COUNT(*)::int
            FROM public.envelopes e
            WHERE e.workspace_id = w.id
          ) AS "envelopeCount"
        FROM public.workspaces w
        WHERE w.company_id = $1
        ORDER BY COALESCE(w.active, true) DESC, lower(w.name) ASC
      `,
      [companyId],
    ).catch(() => []);

    return fallbackRows.map((row) => ({
      active: Boolean(row.active),
      companyId: row.companyId,
      createdAt: Number(row.createdAt),
      defaultExpirationDays: null,
      defaultMaxReminders: 3,
      defaultReminderIntervalDays: 0,
      envelopeCount: Number(row.envelopeCount) || 0,
      id: row.id,
      name: row.name,
      slug: row.slug,
    }));
  }
}

export async function createCompanyDepartment(
  companyId: string,
  name: string,
  database: DbExecutor = getDb(),
): Promise<CompanyDepartmentRecord> {
  const cleanName = name.trim();
  const duplicate = await queryOne<{ id: string }>(
    database,
    `
      SELECT id
      FROM public.workspaces
      WHERE company_id = $1 AND lower(trim(name)) = lower($2)
      LIMIT 1
    `,
    [companyId, cleanName],
  );

  if (duplicate) {
    throw new CompanyMutationError(
      `Já existe um departamento chamado "${cleanName}" nesta empresa.`,
      409,
    );
  }

  const slug = await generateUniqueDepartmentSlug(companyId, cleanName, database);
  const id = `ws_${randomUUID()}`;
  const now = Math.floor(Date.now() / 1000);

  const created = await queryOne<{
    active: boolean;
    companyId: string;
    createdAt: number | string;
    id: string;
    name: string;
    slug: string;
  }>(
    database,
    `
      INSERT INTO public.workspaces (id, company_id, name, slug, active, created_at)
      VALUES ($1, $2, $3, $4, true, $5)
      RETURNING
        id,
        company_id AS "companyId",
        name,
        slug,
        COALESCE(active, true) AS active,
        created_at AS "createdAt"
    `,
    [id, companyId, cleanName, slug, now],
  );

  if (!created) {
    throw new CompanyMutationError(
      "Não foi possível criar o departamento.",
      500,
    );
  }

  return {
    active: Boolean(created.active),
    companyId: created.companyId,
    createdAt: Number(created.createdAt),
    defaultExpirationDays: null,
    defaultMaxReminders: 3,
    defaultReminderIntervalDays: 0,
    envelopeCount: 0,
    id: created.id,
    name: created.name,
    slug: created.slug,
  };
}

export async function updateCompanyDepartment(
  companyId: string,
  departmentId: string,
  input: z.infer<typeof updateDepartmentSchema>,
  database: DbExecutor = getDb(),
): Promise<CompanyDepartmentRecord | null> {
  const existing = await queryOne<{
    active: boolean;
    companyId: string;
    createdAt: number | string;
    defaultExpirationDays: number | null;
    defaultMaxReminders: number | null;
    defaultReminderIntervalDays: number | null;
    id: string;
    name: string;
    slug: string;
  }>(
    database,
    `
      SELECT
        id,
        company_id AS "companyId",
        name,
        slug,
        COALESCE(active, true) AS active,
        default_expiration_days AS "defaultExpirationDays",
        COALESCE(default_reminder_interval_days, 0) AS "defaultReminderIntervalDays",
        COALESCE(default_max_reminders, 3) AS "defaultMaxReminders",
        created_at AS "createdAt"
      FROM public.workspaces
      WHERE id = $1 AND company_id = $2
      LIMIT 1
    `,
    [departmentId, companyId],
  );

  if (!existing) {
    return null;
  }

  const nextName = input.name?.trim() ?? existing.name;
  const nextActive =
    input.active !== undefined ? input.active : Boolean(existing.active);
  const nextExpirationDays =
    input.defaultExpirationDays !== undefined
      ? input.defaultExpirationDays
      : (existing.defaultExpirationDays ?? null);
  const nextReminderInterval =
    input.defaultReminderIntervalDays !== undefined
      ? input.defaultReminderIntervalDays
      : (Number(existing.defaultReminderIntervalDays) || 0);
  const nextMaxReminders =
    input.defaultMaxReminders !== undefined
      ? input.defaultMaxReminders
      : (Number(existing.defaultMaxReminders) || 3);

  if (nextName.toLowerCase() !== existing.name.trim().toLowerCase()) {
    const duplicate = await queryOne<{ id: string }>(
      database,
      `
        SELECT id
        FROM public.workspaces
        WHERE company_id = $1
          AND lower(trim(name)) = lower($2)
          AND id <> $3
        LIMIT 1
      `,
      [companyId, nextName, departmentId],
    );
    if (duplicate) {
      throw new CompanyMutationError(
        `Já existe um departamento chamado "${nextName}" nesta empresa.`,
        409,
      );
    }
  }

  const updated = await queryOne<{
    active: boolean;
    companyId: string;
    createdAt: number | string;
    defaultExpirationDays: number | null;
    defaultMaxReminders: number | null;
    defaultReminderIntervalDays: number | null;
    envelopeCount: number | string;
    id: string;
    name: string;
    slug: string;
  }>(
    database,
    `
      UPDATE public.workspaces
      SET
        name = $1,
        active = $2,
        default_expiration_days = $3,
        default_reminder_interval_days = $4,
        default_max_reminders = $5
      WHERE id = $6 AND company_id = $7
      RETURNING
        id,
        company_id AS "companyId",
        name,
        slug,
        COALESCE(active, true) AS active,
        default_expiration_days AS "defaultExpirationDays",
        COALESCE(default_reminder_interval_days, 0) AS "defaultReminderIntervalDays",
        COALESCE(default_max_reminders, 3) AS "defaultMaxReminders",
        created_at AS "createdAt",
        (
          SELECT COUNT(*)::int
          FROM public.envelopes e
          WHERE e.workspace_id = public.workspaces.id
        ) AS "envelopeCount"
    `,
    [
      nextName,
      nextActive,
      nextExpirationDays,
      nextReminderInterval,
      nextMaxReminders,
      departmentId,
      companyId,
    ],
  );

  if (!updated) {
    return null;
  }

  return {
    active: Boolean(updated.active),
    companyId: updated.companyId,
    createdAt: Number(updated.createdAt),
    defaultExpirationDays: updated.defaultExpirationDays ?? null,
    defaultMaxReminders: Number(updated.defaultMaxReminders) || 3,
    defaultReminderIntervalDays: Number(updated.defaultReminderIntervalDays) || 0,
    envelopeCount: Number(updated.envelopeCount) || 0,
    id: updated.id,
    name: updated.name,
    slug: updated.slug,
  };
}

export async function createCompany(
  input: z.infer<typeof createCompanySchema>,
  database: DbExecutor = getDb(),
): Promise<CompanyWithStats> {
  const now = Math.floor(Date.now() / 1000);
  const id = `cmp_${randomUUID()}`;
  const slug = await generateUniqueCompanySlug(
    input.name,
    input.slug || undefined,
    database,
  );

  const created = await queryOne<CompanyRow>(
    database,
    `
      INSERT INTO public.companies (
        id, slug, name, cnpj, external_code, logo_url, sender_name, sender_email, reply_to_email, active, created_at, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
      RETURNING
        id, slug, name, cnpj,
        external_code AS "externalCode",
        logo_url AS "logoUrl",
        sender_name AS "senderName",
        sender_email AS "senderEmail",
        reply_to_email AS "replyToEmail",
        active,
        created_at AS "createdAt",
        updated_at AS "updatedAt"
    `,
    [
      id,
      slug,
      input.name.trim(),
      normalizeCnpjDigits(input.cnpj),
      input.externalCode?.trim() || null,
      input.logoUrl?.trim() || null,
      input.senderName?.trim() || null,
      input.senderEmail?.trim().toLowerCase() || null,
      input.replyToEmail?.trim().toLowerCase() || null,
      input.active,
      now,
    ],
  );
  if (!created) {
    throw new CompanyMutationError("Não foi possível criar a empresa.", 500);
  }

  const initialNames = Array.from(
    new Set(
      (input.initialDepartments ?? [])
        .map((n) => n.trim())
        .filter((n) => n.length >= 2),
    ),
  );

  let createdDepartments = 0;
  for (const deptName of initialNames) {
    try {
      await createCompanyDepartment(created.id, deptName, database);
      createdDepartments += 1;
    } catch {
      // Ignore duplicate names in initial seed list
    }
  }

  return {
    ...mapCompanyRow(created),
    activeDepartmentCount: createdDepartments,
    departmentCount: createdDepartments,
    envelopeCount: 0,
  };
}

export async function updateCompany(
  companyId: string,
  input: z.infer<typeof updateCompanySchema>,
  database: DbExecutor = getDb(),
): Promise<CompanyRecord | null> {
  const existing = await getCompanyById(companyId, database);
  if (!existing) return null;

  const targetId = existing.id;
  const nextSlug = input.slug ? input.slug.trim().toLowerCase() : existing.slug;

  // Verifica unicidade de slug ignorando o registro atual
  if (nextSlug !== existing.slug) {
    const slugConflict = await queryOne<{ id: string }>(
      database,
      `SELECT id FROM public.companies WHERE slug = $1 AND id <> $2 LIMIT 1`,
      [nextSlug, targetId],
    );
    if (slugConflict) {
      throw new CompanyMutationError(
        "Já existe outra empresa cadastrada com este identificador.",
        409,
      );
    }
  }

  const nextCnpj =
    input.cnpj !== undefined ? normalizeCnpjDigits(input.cnpj) : existing.cnpj;

  // Verifica duplicidade de CNPJ somente quando preenchido, ignorando o registro atual
  if (nextCnpj && nextCnpj !== existing.cnpj) {
    const cnpjConflict = await queryOne<{ id: string; name: string }>(
      database,
      `SELECT id, name FROM public.companies WHERE cnpj = $1 AND id <> $2 LIMIT 1`,
      [nextCnpj, targetId],
    );
    if (cnpjConflict) {
      throw new CompanyMutationError(
        `Este CNPJ já está cadastrado na empresa "${cnpjConflict.name}".`,
        409,
      );
    }
  }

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
        sender_email = $7,
        reply_to_email = $8,
        active = $9,
        updated_at = $10
      WHERE id = $11
      RETURNING
        id, slug, name, cnpj,
        external_code AS "externalCode",
        logo_url AS "logoUrl",
        sender_name AS "senderName",
        sender_email AS "senderEmail",
        reply_to_email AS "replyToEmail",
        active,
        created_at AS "createdAt",
        updated_at AS "updatedAt"
    `,
    [
      nextSlug,
      input.name?.trim() ?? existing.name,
      nextCnpj,
      input.externalCode !== undefined
        ? input.externalCode?.trim() || null
        : existing.externalCode,
      input.logoUrl !== undefined
        ? input.logoUrl?.trim() || null
        : existing.logoUrl,
      input.senderName !== undefined
        ? input.senderName?.trim() || null
        : existing.senderName,
      input.senderEmail !== undefined
        ? input.senderEmail?.trim().toLowerCase() || null
        : existing.senderEmail,
      input.replyToEmail !== undefined
        ? input.replyToEmail?.trim().toLowerCase() || null
        : existing.replyToEmail,
      input.active ?? existing.active,
      now,
      targetId,
    ],
  );
  return updated ? mapCompanyRow(updated) : null;
}
