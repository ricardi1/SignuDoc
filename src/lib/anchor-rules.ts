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
  createdAt: number;
  fieldType: AnchorFieldType;
  height: number;
  id: string;
  isGlobalDefault: boolean;
  maskBackground: boolean;
  offsetX: number;
  offsetY: number;
  prefix: string;
  required: boolean;
  updatedAt: number;
  width: number;
  workspaceId: string | null;
};

export const DEFAULT_GLOBAL_ANCHOR_RULES: readonly Omit<
  AnchorRuleRecord,
  "createdAt" | "isGlobalDefault" | "updatedAt" | "workspaceId"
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

function mapRow(row: AnchorRuleRow): AnchorRuleRecord {
  return {
    active: Boolean(row.active),
    applyAllOccurrences: Boolean(row.applyAllOccurrences),
    createdAt: Number(row.createdAt),
    fieldType: row.fieldType,
    height: Number(row.height),
    id: row.id,
    isGlobalDefault: row.workspaceId === null,
    maskBackground: Boolean(row.maskBackground),
    offsetX: Number(row.offsetX),
    offsetY: Number(row.offsetY),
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
    createdAt: now,
    isGlobalDefault: true,
    updatedAt: now,
    workspaceId: null,
  }));
}

/**
 * Lists effective anchor rules for a workspace: global defaults merged with
 * workspace-specific overrides and custom prefixes.
 */
export async function listEffectiveAnchorRulesForWorkspace(
  workspaceId: string,
  database: DbExecutor = getDb(),
): Promise<AnchorRuleRecord[]> {
  try {
    const rows = await queryMany<AnchorRuleRow>(
      database,
      `
        SELECT
          id,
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
        WHERE workspace_id IS NULL OR workspace_id = $1
        ORDER BY (workspace_id IS NOT NULL) ASC, prefix ASC
      `,
      [workspaceId],
    );

    if (rows.length === 0) {
      return fallbackDefaultRules();
    }

    const byPrefix = new Map<string, AnchorRuleRecord>();
    for (const row of rows) {
      const mapped = mapRow(row);
      byPrefix.set(mapped.prefix, mapped);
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

export async function upsertWorkspaceAnchorRule(
  workspaceId: string,
  input: z.infer<typeof createAnchorRuleSchema>,
  database: DbExecutor = getDb(),
): Promise<AnchorRuleRecord> {
  const now = Math.floor(Date.now() / 1000);
  const id = `ar_${randomUUID()}`;

  const existing = await queryOne<{ id: string }>(
    database,
    `
      SELECT id
      FROM public.anchor_rules
      WHERE workspace_id = $1 AND prefix = $2
      LIMIT 1
    `,
    [workspaceId, input.prefix],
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
        WHERE id = $11 AND workspace_id = $12
        RETURNING
          id,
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
        workspaceId,
      ],
    );

    if (!updated) {
      throw new Error("Não foi possível atualizar a regra de âncora.");
    }
    return mapRow(updated);
  }

  const inserted = await queryOne<AnchorRuleRow>(
    database,
    `
      INSERT INTO public.anchor_rules (
        id, workspace_id, prefix, field_type, width, height, offset_x, offset_y,
        mask_background, required, active, apply_all_occurrences, created_at, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13)
      RETURNING
        id,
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
      workspaceId,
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

  return mapRow(inserted);
}

export async function updateWorkspaceAnchorRule(
  workspaceId: string,
  ruleId: string,
  input: z.infer<typeof updateAnchorRuleSchema>,
  database: DbExecutor = getDb(),
): Promise<AnchorRuleRecord | null> {
  const existing = await queryOne<AnchorRuleRow>(
    database,
    `
      SELECT
        id,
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
      WHERE id = $1 AND (workspace_id = $2 OR workspace_id IS NULL)
      LIMIT 1
    `,
    [ruleId, workspaceId],
  );

  if (!existing) {
    return null;
  }

  // If editing a global default from a workspace, create a workspace-scoped override
  if (existing.workspaceId === null) {
    return upsertWorkspaceAnchorRule(
      workspaceId,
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
      WHERE id = $11 AND workspace_id = $12
      RETURNING
        id,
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
      workspaceId,
    ],
  );

  return updated ? mapRow(updated) : null;
}

export async function deleteWorkspaceAnchorRule(
  workspaceId: string,
  ruleId: string,
  database: DbExecutor = getDb(),
): Promise<boolean> {
  const result = await database.query(
    `DELETE FROM public.anchor_rules WHERE id = $1 AND workspace_id = $2`,
    [ruleId, workspaceId],
  );
  return (result.rowCount ?? 0) > 0;
}
