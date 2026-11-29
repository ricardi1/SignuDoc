import { randomUUID } from "node:crypto";
import { z } from "zod";

import { isAdminUser } from "./auth/admin.ts";
import {
  type DbExecutor,
  type DbPool,
  getDb,
  queryMany,
  queryOne,
  withTransaction,
} from "./db/connection.ts";
import { canUserAccessWorkspace } from "./workspaces.ts";

export const ORGANIZATION_COLOR_PRESETS = [
  "#4f46e5",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#ec4899",
  "#64748b",
] as const;

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Informe uma cor hexadecimal válida (ex.: #4f46e5).");

const labelNameSchema = z
  .string()
  .trim()
  .min(1, "O nome é obrigatório.")
  .max(60, "O nome pode ter no máximo 60 caracteres.");

export const createFolderSchema = z.object({
  color: hexColorSchema.optional().default("#4f46e5"),
  name: labelNameSchema,
});

export const updateFolderSchema = z
  .object({
    color: hexColorSchema.optional(),
    name: labelNameSchema.optional(),
  })
  .refine((value) => value.name !== undefined || value.color !== undefined, {
    message: "Informe um novo nome ou uma nova cor.",
  });

export const createTagSchema = z.object({
  color: hexColorSchema.optional().default("#0ea5e9"),
  name: labelNameSchema,
});

export const updateTagSchema = z
  .object({
    color: hexColorSchema.optional(),
    name: labelNameSchema.optional(),
  })
  .refine((value) => value.name !== undefined || value.color !== undefined, {
    message: "Informe um novo nome ou uma nova cor.",
  });

export const updateEnvelopeOrganizationSchema = z.object({
  folderId: z.string().trim().min(1).nullable().optional(),
  tagIds: z.array(z.string().trim().min(1)).max(30).optional(),
});

export type FolderRecord = {
  color: string;
  createdAt: number;
  id: string;
  name: string;
};

export type TagRecord = {
  color: string;
  createdAt: number;
  id: string;
  name: string;
};

export type EnvelopeOrganization = {
  folder: FolderRecord | null;
  tags: TagRecord[];
};

export class OrganizationMutationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "OrganizationMutationError";
    this.statusCode = statusCode;
  }
}

function buildInClause(count: number, startAt = 1): string {
  return Array.from({ length: count }, (_, i) => `$${i + startAt}`).join(", ");
}

export async function listFolders(
  database: DbExecutor = getDb(),
  workspaceId?: string,
): Promise<FolderRecord[]> {
  const rows = await queryMany<{
    color: string;
    createdAt: number;
    id: string;
    name: string;
  }>(
    database,
    workspaceId
      ? `
          SELECT
            id,
            name,
            color,
            created_at AS "createdAt"
          FROM folders
          WHERE workspace_id = $1
          ORDER BY lower(name) ASC, created_at ASC
        `
      : `
          SELECT
            id,
            name,
            color,
            created_at AS "createdAt"
          FROM folders
          ORDER BY lower(name) ASC, created_at ASC
        `,
    workspaceId ? [workspaceId] : [],
  );

  return rows.map((row) => ({
    color: row.color,
    createdAt: Number(row.createdAt),
    id: row.id,
    name: row.name,
  }));
}

export async function createFolder(
  input: unknown,
  database: DbExecutor = getDb(),
  workspaceId?: string,
): Promise<FolderRecord> {
  const parsed = createFolderSchema.parse(input);
  const id = randomUUID();
  const createdAt = Math.floor(Date.now() / 1000);

  await database.query(
    `
      INSERT INTO folders (id, name, color, created_at, workspace_id)
      VALUES ($1, $2, $3, $4, $5)
    `,
    [id, parsed.name, parsed.color, createdAt, workspaceId ?? null],
  );

  return {
    color: parsed.color,
    createdAt,
    id,
    name: parsed.name,
  };
}

export async function updateFolder(
  id: string,
  input: unknown,
  database: DbExecutor = getDb(),
  actorUserId?: string,
): Promise<FolderRecord> {
  const parsed = updateFolderSchema.parse(input);
  const existing = await queryOne<{
    color: string;
    createdAt: number;
    id: string;
    name: string;
    workspaceId: string | null;
  }>(
    database,
    `
      SELECT id, name, color, created_at AS "createdAt", workspace_id AS "workspaceId"
      FROM folders
      WHERE id = $1
    `,
    [id],
  );

  if (!existing) {
    throw new OrganizationMutationError("Pasta não encontrada.", 404);
  }

  if (
    actorUserId &&
    !(await canUserAccessWorkspace(actorUserId, existing.workspaceId, database))
  ) {
    throw new OrganizationMutationError(
      "Você não tem permissão para editar pastas deste departamento.",
      403,
    );
  }

  const nextName = parsed.name ?? existing.name;
  const nextColor = parsed.color ?? existing.color;

  await database.query(
    `
      UPDATE folders
      SET name = $1, color = $2
      WHERE id = $3
    `,
    [nextName, nextColor, id],
  );

  return {
    color: nextColor,
    createdAt: Number(existing.createdAt),
    id: existing.id,
    name: nextName,
  };
}

export async function deleteFolder(
  id: string,
  database: DbExecutor = getDb(),
  actorUserId?: string,
): Promise<void> {
  const existing = await queryOne<{
    id: string;
    workspaceId: string | null;
  }>(
    database,
    `SELECT id, workspace_id AS "workspaceId" FROM folders WHERE id = $1`,
    [id],
  );

  if (!existing) {
    throw new OrganizationMutationError("Pasta não encontrada.", 404);
  }

  if (
    actorUserId &&
    !(await canUserAccessWorkspace(actorUserId, existing.workspaceId, database))
  ) {
    throw new OrganizationMutationError(
      "Você não tem permissão para excluir pastas deste departamento.",
      403,
    );
  }

  await database.query(`DELETE FROM folders WHERE id = $1`, [id]);
}

export async function listTags(
  database: DbExecutor = getDb(),
  workspaceId?: string,
): Promise<TagRecord[]> {
  const rows = await queryMany<{
    color: string;
    createdAt: number;
    id: string;
    name: string;
  }>(
    database,
    workspaceId
      ? `
          SELECT
            id,
            name,
            color,
            created_at AS "createdAt"
          FROM tags
          WHERE workspace_id = $1
          ORDER BY lower(name) ASC, created_at ASC
        `
      : `
          SELECT
            id,
            name,
            color,
            created_at AS "createdAt"
          FROM tags
          ORDER BY lower(name) ASC, created_at ASC
        `,
    workspaceId ? [workspaceId] : [],
  );

  return rows.map((row) => ({
    color: row.color,
    createdAt: Number(row.createdAt),
    id: row.id,
    name: row.name,
  }));
}

export async function createTag(
  input: unknown,
  database: DbExecutor = getDb(),
  workspaceId?: string,
): Promise<TagRecord> {
  const parsed = createTagSchema.parse(input);
  const id = randomUUID();
  const createdAt = Math.floor(Date.now() / 1000);

  await database.query(
    `
      INSERT INTO tags (id, name, color, created_at, workspace_id)
      VALUES ($1, $2, $3, $4, $5)
    `,
    [id, parsed.name, parsed.color, createdAt, workspaceId ?? null],
  );

  return {
    color: parsed.color,
    createdAt,
    id,
    name: parsed.name,
  };
}

export async function updateTag(
  id: string,
  input: unknown,
  database: DbExecutor = getDb(),
  actorUserId?: string,
): Promise<TagRecord> {
  const parsed = updateTagSchema.parse(input);
  const existing = await queryOne<{
    color: string;
    createdAt: number;
    id: string;
    name: string;
    workspaceId: string | null;
  }>(
    database,
    `
      SELECT id, name, color, created_at AS "createdAt", workspace_id AS "workspaceId"
      FROM tags
      WHERE id = $1
    `,
    [id],
  );

  if (!existing) {
    throw new OrganizationMutationError("Etiqueta não encontrada.", 404);
  }

  if (
    actorUserId &&
    !(await canUserAccessWorkspace(actorUserId, existing.workspaceId, database))
  ) {
    throw new OrganizationMutationError(
      "Você não tem permissão para editar etiquetas deste departamento.",
      403,
    );
  }

  const nextName = parsed.name ?? existing.name;
  const nextColor = parsed.color ?? existing.color;

  await database.query(
    `
      UPDATE tags
      SET name = $1, color = $2
      WHERE id = $3
    `,
    [nextName, nextColor, id],
  );

  return {
    color: nextColor,
    createdAt: Number(existing.createdAt),
    id: existing.id,
    name: nextName,
  };
}

export async function deleteTag(
  id: string,
  database: DbExecutor = getDb(),
  actorUserId?: string,
): Promise<void> {
  const existing = await queryOne<{
    id: string;
    workspaceId: string | null;
  }>(
    database,
    `SELECT id, workspace_id AS "workspaceId" FROM tags WHERE id = $1`,
    [id],
  );

  if (!existing) {
    throw new OrganizationMutationError("Etiqueta não encontrada.", 404);
  }

  if (
    actorUserId &&
    !(await canUserAccessWorkspace(actorUserId, existing.workspaceId, database))
  ) {
    throw new OrganizationMutationError(
      "Você não tem permissão para excluir etiquetas deste departamento.",
      403,
    );
  }

  await database.query(`DELETE FROM tags WHERE id = $1`, [id]);
}

export async function listEnvelopeOrganizations(
  envelopeIds: readonly string[],
  database: DbExecutor = getDb(),
): Promise<Map<string, EnvelopeOrganization>> {
  const map = new Map<string, EnvelopeOrganization>();

  for (const id of envelopeIds) {
    map.set(id, { folder: null, tags: [] });
  }

  if (envelopeIds.length === 0) {
    return map;
  }

  const placeholders = buildInClause(envelopeIds.length);
  const [folderRows, tagRows] = await Promise.all([
    queryMany<{
      envelopeId: string;
      folderColor: string | null;
      folderCreatedAt: number | null;
      folderId: string | null;
      folderName: string | null;
    }>(
      database,
      `
        SELECT
          e.id AS "envelopeId",
          f.id AS "folderId",
          f.name AS "folderName",
          f.color AS "folderColor",
          f.created_at AS "folderCreatedAt"
        FROM envelopes e
        LEFT JOIN folders f ON f.id = e.folder_id
        WHERE e.id IN (${placeholders})
      `,
      envelopeIds,
    ),
    queryMany<{
      envelopeId: string;
      tagColor: string;
      tagCreatedAt: number;
      tagId: string;
      tagName: string;
    }>(
      database,
      `
        SELECT
          et.envelope_id AS "envelopeId",
          t.id AS "tagId",
          t.name AS "tagName",
          t.color AS "tagColor",
          t.created_at AS "tagCreatedAt"
        FROM envelope_tags et
        JOIN tags t ON t.id = et.tag_id
        WHERE et.envelope_id IN (${placeholders})
        ORDER BY lower(t.name) ASC, t.created_at ASC
      `,
      envelopeIds,
    ),
  ]);

  for (const row of folderRows) {
    const entry = map.get(row.envelopeId);

    if (entry && row.folderId && row.folderName && row.folderColor) {
      entry.folder = {
        color: row.folderColor,
        createdAt: Number(row.folderCreatedAt ?? 0),
        id: row.folderId,
        name: row.folderName,
      };
    }
  }

  for (const row of tagRows) {
    const entry = map.get(row.envelopeId);

    if (entry) {
      entry.tags.push({
        color: row.tagColor,
        createdAt: Number(row.tagCreatedAt),
        id: row.tagId,
        name: row.tagName,
      });
    }
  }

  return map;
}

export async function getEnvelopeOrganization(
  envelopeId: string,
  database: DbExecutor = getDb(),
): Promise<EnvelopeOrganization> {
  return (
    (await listEnvelopeOrganizations([envelopeId], database)).get(
      envelopeId,
    ) ?? {
      folder: null,
      tags: [],
    }
  );
}

export async function setEnvelopeOrganization(
  userId: string,
  envelopeId: string,
  input: unknown,
  database: DbPool = getDb(),
): Promise<EnvelopeOrganization> {
  const parsed = updateEnvelopeOrganizationSchema.parse(input);
  const envelope = await queryOne<{
    id: string;
    userId: string;
    workspaceId: string | null;
  }>(
    database,
    `SELECT id, user_id AS "userId", workspace_id AS "workspaceId" FROM envelopes WHERE id = $1`,
    [envelopeId],
  );

  if (!envelope) {
    throw new OrganizationMutationError("Envelope não encontrado.", 404);
  }

  if (
    !(await canUserAccessWorkspace(userId, envelope.workspaceId, database))
  ) {
    throw new OrganizationMutationError(
      "Você não tem permissão para acessar envelopes deste departamento.",
      403,
    );
  }

  if (envelope.userId !== userId) {
    const admin = await isAdminUser(userId, database);
    if (!admin) {
      throw new OrganizationMutationError("Envelope não encontrado.", 404);
    }
  }

  if (parsed.folderId !== undefined && parsed.folderId !== null) {
    const folderExists = await queryOne<{ id: string }>(
      database,
      `SELECT id FROM folders WHERE id = $1`,
      [parsed.folderId],
    );

    if (!folderExists) {
      throw new OrganizationMutationError("Pasta não encontrada.", 400);
    }
  }

  const uniqueTagIds =
    parsed.tagIds !== undefined ? Array.from(new Set(parsed.tagIds)) : undefined;

  if (uniqueTagIds && uniqueTagIds.length > 0) {
    const validTags = await queryMany<{ id: string }>(
      database,
      `SELECT id FROM tags WHERE id IN (${buildInClause(uniqueTagIds.length)})`,
      uniqueTagIds,
    );

    if (validTags.length !== uniqueTagIds.length) {
      throw new OrganizationMutationError(
        "Uma ou mais etiquetas selecionadas não existem.",
        400,
      );
    }
  }

  await withTransaction(async (tx) => {
    if (parsed.folderId !== undefined) {
      await tx.query(
        `UPDATE envelopes SET folder_id = $1 WHERE id = $2`,
        [parsed.folderId, envelopeId],
      );
    }

    if (uniqueTagIds !== undefined) {
      await tx.query(`DELETE FROM envelope_tags WHERE envelope_id = $1`, [
        envelopeId,
      ]);

      for (const tagId of uniqueTagIds) {
        await tx.query(
          `INSERT INTO envelope_tags (envelope_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [envelopeId, tagId],
        );
      }
    }
  }, database);

  return getEnvelopeOrganization(envelopeId, database);
}
