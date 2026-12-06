import { randomUUID } from "node:crypto";
import { z } from "zod";

import {
  type DbExecutor,
  getDb,
  queryMany,
  queryOne,
} from "./db/connection.ts";
import { isMissingSchemaError } from "./settings.ts";

export const ANCHOR_FIELD_TYPES = [
  "signature",
  "initials",
  "date",
  "name",
  "cpf",
  "text",
  "checkbox",
] as const;

export type AnchorFieldType = (typeof ANCHOR_FIELD_TYPES)[number];

export type AnchorRuleRecord = {
  active: boolean;
  applyAllOccurrences: boolean;
  companyId: string | null;
  createdAt: number;
  fieldType: AnchorFieldType;
  height: number;
  id: string;
  isGlobalDefault: boolean;
  maskBackground: boolean;
  offsetX: number;
  offsetY: number;
  overridesGlobal: boolean;
  prefix: string;
  required: boolean;
  updatedAt: number;
  width: number;
  workspaceId: string | null;
};

export const DEFAULT_GLOBAL_ANCHOR_RULES: readonly Omit<
  AnchorRuleRecord,
  | "companyId"
  | "createdAt"
  | "isGlobalDefault"
  | "overridesGlobal"
  | "updatedAt"
  | "workspaceId"
>[] = [
  {
    active: true,
    applyAllOccurrences: false,
    fieldType: "signature",
    height: 48,
    id: "ar_global_ass",
    maskBackground: true,
    offsetX: 0,
    offsetY: 0,
    prefix: "ASS",
    required: true,
    width: 180,
  },
  {
    active: true,
    applyAllOccurrences: true,
    fieldType: "initials",
    height: 32,
    id: "ar_global_rub",
    maskBackground: true,
    offsetX: 0,
    offsetY: 0,
    prefix: "RUB",
    required: true,
    width: 72,
  },
  {
    active: true,
    applyAllOccurrences: false,
    fieldType: "date",
    height: 20,
    id: "ar_global_dat",
    maskBackground: true,
    offsetX: 0,
    offsetY: 0,
    prefix: "DAT",
    required: true,
    width: 95,
  },
  {
    active: true,
    applyAllOccurrences: false,
    fieldType: "name",
    height: 20,
    id: "ar_global_nom",
    maskBackground: true,
    offsetX: 0,
    offsetY: 0,
    prefix: "NOM",
    required: true,
    width: 180,
  },
  {
    active: true,
    applyAllOccurrences: false,
    fieldType: "cpf",
    height: 20,
    id: "ar_global_cpf",
    maskBackground: true,
    offsetX: 0,
    offsetY: 0,
    prefix: "CPF",
    required: true,
    width: 110,
  },
  {
    active: true,
    applyAllOccurrences: false,
    fieldType: "text",
    height: 24,
    id: "ar_global_txt",
    maskBackground: true,
    offsetX: 0,
    offsetY: 0,
    prefix: "TXT",
    required: true,
    width: 180,
  },
  {
    active: true,
    applyAllOccurrences: false,
    fieldType: "checkbox",
    height: 16,
    id: "ar_global_chk",
    maskBackground: true,
    offsetX: 0,
    offsetY: 0,
    prefix: "CHK",
    required: false,
    width: 16,
  },
];

const prefixSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    /^[A-Z0-9]{2,20}$/,
    "O prefixo deve conter apenas letras maiúsculas e números (2 a 20 caracteres, ex.: ASS, ASSM, RUB).",
  );

export const createAnchorRuleSchema = z.object({
  active: z.boolean().optional().default(true),
  applyAllOccurrences: z.boolean().optional().default(false),
  fieldType: z.enum(ANCHOR_FIELD_TYPES),
  height: z.coerce.number().positive().max(600),
  maskBackground: z.boolean().optional().default(true),
  offsetX: z.coerce.number().min(-500).max(500).optional().default(0),
  offsetY: z.coerce.number().min(-500).max(500).optional().default(0),
  prefix: prefixSchema,
  required: z.boolean().optional().default(true),
  width: z.coerce.number().positive().max(600),
});

export const updateAnchorRuleSchema = z.object({
  active: z.boolean().optional(),
  applyAllOccurrences: z.boolean().optional(),
  fieldType: z.enum(ANCHOR_FIELD_TYPES).optional(),
  height: z.coerce.number().positive().max(600).optional(),
  maskBackground: z.boolean().optional(),
  offsetX: z.coerce.number().min(-500).max(500).optional(),
  offsetY: z.coerce.number().min(-500).max(500).optional(),
  required: z.boolean().optional(),
  width: z.coerce.number().positive().max(600).optional(),
});

type AnchorRuleRow = {
  active: boolean;
  applyAllOccurrences: boolean;
  companyId: string | null;
  createdAt: number | string;
  fieldType: AnchorFieldType;
  height: number;
  id: string;
  maskBackground: boolean;
  offsetX: number;
  offsetY: number;
  prefix: string;
  required: boolean;
  updatedAt: number | string;
  width: number;
  workspaceId: string | null;
};

function mapRow(
  row: AnchorRuleRow,
  overridesGlobal = false,
): AnchorRuleRecord {
  return {
    active: Boolean(row.active),
    applyAllOccurrences: Boolean(row.applyAllOccurrences),
    companyId: row.companyId,
    createdAt: Number(row.createdAt),
    fieldType: row.fieldType,
    height: Number(row.height),
    id: row.id,
    isGlobalDefault: row.companyId === null,
    maskBackground: Boolean(row.maskBackground),
    offsetX: Number(row.offsetX),
    offsetY: Number(row.offsetY),
    overridesGlobal,
    prefix: row.prefix.toUpperCase(),
    required: Boolean(row.required),
    updatedAt: Number(row.updatedAt),
    width: Number(row.width),
    workspaceId: row.workspaceId,
  };
}

function fallbackDefaultRules(): AnchorRuleRecord[] {
  const now = Math.floor(Date.now() / 1000);
  return DEFAULT_GLOBAL_ANCHOR_RULES.map((rule) => ({
    ...rule,
    companyId: null,
    createdAt: now,
    isGlobalDefault: true,
    overridesGlobal: false,
    updatedAt: now,
    workspaceId: null,
  }));
}

/**
 * Lists global rules (`companyId === null`) or effective rules for a company
 * (global defaults overlaid by company overrides and company-exclusive prefixes).
 */
export async function listEffectiveAnchorRulesForCompany(
  companyId: string | null,
  database: DbExecutor = getDb(),
): Promise<AnchorRuleRecord[]> {
  try {
    const rows = companyId
      ? await queryMany<AnchorRuleRow>(
          database,
          `
            SELECT
              id,
              company_id AS "companyId",
              workspace_id AS "workspaceId",
              prefix,
              field_type AS "fieldType",
              width,
              height,
              offset_x AS "offsetX",
              offset_y AS "offsetY",
              mask_background AS "maskBackground",
              required,
              active,
              apply_all_occurrences AS "applyAllOccurrences",
              created_at AS "createdAt",
              updated_at AS "updatedAt"
            FROM public.anchor_rules
            WHERE company_id IS NULL OR company_id = $1
            ORDER BY (company_id IS NOT NULL) ASC, prefix ASC
          `,
          [companyId],
        )
      : await queryMany<AnchorRuleRow>(
          database,
          `
            SELECT
              id,
              company_id AS "companyId",
              workspace_id AS "workspaceId",
              prefix,
              field_type AS "fieldType",
              width,
              height,
              offset_x AS "offsetX",
              offset_y AS "offsetY",
              mask_background AS "maskBackground",
              required,
              active,
              apply_all_occurrences AS "applyAllOccurrences",
              created_at AS "createdAt",
              updated_at AS "updatedAt"
            FROM public.anchor_rules
            WHERE company_id IS NULL
            ORDER BY prefix ASC
          `,
        );

    if (rows.length === 0) {
      return fallbackDefaultRules();
    }

    const globalPrefixes = new Set<string>();
    const byPrefix = new Map<string, AnchorRuleRecord>();

    for (const row of rows) {
      const prefix = row.prefix.toUpperCase();
      if (row.companyId === null) {
        globalPrefixes.add(prefix);
        byPrefix.set(prefix, mapRow(row, false));
      } else {
        byPrefix.set(prefix, mapRow(row, globalPrefixes.has(prefix)));
      }
    }

    return Array.from(byPrefix.values()).sort((a, b) =>
      a.prefix.localeCompare(b.prefix),
    );
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return fallbackDefaultRules();
    }
    throw error;
  }
}

/**
 * Resolves the workspace's owning company and loads its effective anchor rules.
 */
export async function listEffectiveAnchorRulesForWorkspace(
  workspaceId: string,
  database: DbExecutor = getDb(),
): Promise<AnchorRuleRecord[]> {
  try {
    const ws = await queryOne<{ companyId: string | null }>(
      database,
      `SELECT company_id AS "companyId" FROM public.workspaces WHERE id = $1 LIMIT 1`,
      [workspaceId],
    );
    return listEffectiveAnchorRulesForCompany(ws?.companyId ?? null, database);
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return fallbackDefaultRules();
    }
    throw error;
  }
}

export async function upsertCompanyAnchorRule(
  companyId: string | null,
  input: z.infer<typeof createAnchorRuleSchema>,
  database: DbExecutor = getDb(),
): Promise<AnchorRuleRecord> {
  const now = Math.floor(Date.now() / 1000);
  const id = `ar_${randomUUID()}`;

  const existing = companyId
    ? await queryOne<{ id: string }>(
        database,
        `SELECT id FROM public.anchor_rules WHERE company_id = $1 AND prefix = $2 LIMIT 1`,
        [companyId, input.prefix],
      )
    : await queryOne<{ id: string }>(
        database,
        `SELECT id FROM public.anchor_rules WHERE company_id IS NULL AND prefix = $1 LIMIT 1`,
        [input.prefix],
      );

  if (existing) {
    const updated = await queryOne<AnchorRuleRow>(
      database,
      `
        UPDATE public.anchor_rules
        SET
          field_type = $1,
          width = $2,
          height = $3,
          offset_x = $4,
          offset_y = $5,
          mask_background = $6,
          required = $7,
          active = $8,
          apply_all_occurrences = $9,
          updated_at = $10
        WHERE id = $11
        RETURNING
          id,
          company_id AS "companyId",
          workspace_id AS "workspaceId",
          prefix,
          field_type AS "fieldType",
          width,
          height,
          offset_x AS "offsetX",
          offset_y AS "offsetY",
          mask_background AS "maskBackground",
          required,
          active,
          apply_all_occurrences AS "applyAllOccurrences",
          created_at AS "createdAt",
          updated_at AS "updatedAt"
      `,
      [
        input.fieldType,
        input.width,
        input.height,
        input.offsetX,
        input.offsetY,
        input.maskBackground,
        input.required,
        input.active,
        input.applyAllOccurrences,
        now,
        existing.id,
      ],
    );
    if (!updated) {
      throw new Error("Não foi possível atualizar a regra de âncora.");
    }
    return mapRow(updated, companyId !== null);
  }

  const inserted = await queryOne<AnchorRuleRow>(
    database,
    `
      INSERT INTO public.anchor_rules (
        id, company_id, workspace_id, prefix, field_type, width, height, offset_x, offset_y,
        mask_background, required, active, apply_all_occurrences, created_at, updated_at
      )
      VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13)
      RETURNING
        id,
        company_id AS "companyId",
        workspace_id AS "workspaceId",
        prefix,
        field_type AS "fieldType",
        width,
        height,
        offset_x AS "offsetX",
        offset_y AS "offsetY",
        mask_background AS "maskBackground",
        required,
        active,
        apply_all_occurrences AS "applyAllOccurrences",
        created_at AS "createdAt",
        updated_at AS "updatedAt"
    `,
    [
      id,
      companyId,
      input.prefix,
      input.fieldType,
      input.width,
      input.height,
      input.offsetX,
      input.offsetY,
      input.maskBackground,
      input.required,
      input.active,
      input.applyAllOccurrences,
      now,
    ],
  );

  if (!inserted) {
    throw new Error("Não foi possível criar a regra de âncora.");
  }

  return mapRow(inserted, companyId !== null);
}

export async function updateCompanyAnchorRule(
  companyId: string | null,
  ruleId: string,
  input: z.infer<typeof updateAnchorRuleSchema>,
  database: DbExecutor = getDb(),
): Promise<AnchorRuleRecord | null> {
  const existing = await queryOne<AnchorRuleRow>(
    database,
    companyId
      ? `
          SELECT
            id, company_id AS "companyId", workspace_id AS "workspaceId", prefix,
            field_type AS "fieldType", width, height, offset_x AS "offsetX",
            offset_y AS "offsetY", mask_background AS "maskBackground",
            required, active, apply_all_occurrences AS "applyAllOccurrences",
            created_at AS "createdAt", updated_at AS "updatedAt"
          FROM public.anchor_rules
          WHERE id = $1 AND (company_id = $2 OR company_id IS NULL)
          LIMIT 1
        `
      : `
          SELECT
            id, company_id AS "companyId", workspace_id AS "workspaceId", prefix,
            field_type AS "fieldType", width, height, offset_x AS "offsetX",
            offset_y AS "offsetY", mask_background AS "maskBackground",
            required, active, apply_all_occurrences AS "applyAllOccurrences",
            created_at AS "createdAt", updated_at AS "updatedAt"
          FROM public.anchor_rules
          WHERE id = $1 AND company_id IS NULL
          LIMIT 1
        `,
    companyId ? [ruleId, companyId] : [ruleId],
  );

  if (!existing) {
    return null;
  }

  // Editing a global default inside a company creates a company override
  if (companyId !== null && existing.companyId === null) {
    return upsertCompanyAnchorRule(
      companyId,
      {
        active: input.active ?? Boolean(existing.active),
        applyAllOccurrences:
          input.applyAllOccurrences ?? Boolean(existing.applyAllOccurrences),
        fieldType: input.fieldType ?? existing.fieldType,
        height: input.height ?? Number(existing.height),
        maskBackground:
          input.maskBackground ?? Boolean(existing.maskBackground),
        offsetX: input.offsetX ?? Number(existing.offsetX),
        offsetY: input.offsetY ?? Number(existing.offsetY),
        prefix: existing.prefix.toUpperCase(),
        required: input.required ?? Boolean(existing.required),
        width: input.width ?? Number(existing.width),
      },
      database,
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const updated = await queryOne<AnchorRuleRow>(
    database,
    `
      UPDATE public.anchor_rules
      SET
        field_type = $1,
        width = $2,
        height = $3,
        offset_x = $4,
        offset_y = $5,
        mask_background = $6,
        required = $7,
        active = $8,
        apply_all_occurrences = $9,
        updated_at = $10
      WHERE id = $11
      RETURNING
        id, company_id AS "companyId", workspace_id AS "workspaceId", prefix,
        field_type AS "fieldType", width, height, offset_x AS "offsetX",
        offset_y AS "offsetY", mask_background AS "maskBackground",
        required, active, apply_all_occurrences AS "applyAllOccurrences",
        created_at AS "createdAt", updated_at AS "updatedAt"
    `,
    [
      input.fieldType ?? existing.fieldType,
      input.width ?? Number(existing.width),
      input.height ?? Number(existing.height),
      input.offsetX ?? Number(existing.offsetX),
      input.offsetY ?? Number(existing.offsetY),
      input.maskBackground ?? Boolean(existing.maskBackground),
      input.required ?? Boolean(existing.required),
      input.active ?? Boolean(existing.active),
      input.applyAllOccurrences ?? Boolean(existing.applyAllOccurrences),
      now,
      ruleId,
    ],
  );

  return updated ? mapRow(updated, companyId !== null) : null;
}

export async function deleteCompanyAnchorRule(
  companyId: string | null,
  ruleId: string,
  database: DbExecutor = getDb(),
): Promise<boolean> {
  const result = companyId
    ? await database.query(
        `DELETE FROM public.anchor_rules WHERE id = $1 AND company_id = $2`,
        [ruleId, companyId],
      )
    : await database.query(
        `DELETE FROM public.anchor_rules WHERE id = $1 AND company_id IS NULL`,
        [ruleId],
      );
  return (result.rowCount ?? 0) > 0;
}

// Backward-compatible workspace wrappers delegating to the workspace's owning company
export async function upsertWorkspaceAnchorRule(
  workspaceId: string,
  input: z.infer<typeof createAnchorRuleSchema>,
  database: DbExecutor = getDb(),
): Promise<AnchorRuleRecord> {
  const ws = await queryOne<{ companyId: string | null }>(
    database,
    `SELECT company_id AS "companyId" FROM public.workspaces WHERE id = $1 LIMIT 1`,
    [workspaceId],
  );
  return upsertCompanyAnchorRule(ws?.companyId ?? null, input, database);
}

export async function updateWorkspaceAnchorRule(
  workspaceId: string,
  ruleId: string,
  input: z.infer<typeof updateAnchorRuleSchema>,
  database: DbExecutor = getDb(),
): Promise<AnchorRuleRecord | null> {
  const ws = await queryOne<{ companyId: string | null }>(
    database,
    `SELECT company_id AS "companyId" FROM public.workspaces WHERE id = $1 LIMIT 1`,
    [workspaceId],
  );
  return updateCompanyAnchorRule(ws?.companyId ?? null, ruleId, input, database);
}

export async function deleteWorkspaceAnchorRule(
  workspaceId: string,
  ruleId: string,
  database: DbExecutor = getDb(),
): Promise<boolean> {
  const ws = await queryOne<{ companyId: string | null }>(
    database,
    `SELECT company_id AS "companyId" FROM public.workspaces WHERE id = $1 LIMIT 1`,
    [workspaceId],
  );
  return deleteCompanyAnchorRule(ws?.companyId ?? null, ruleId, database);
}
