import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";

import {
  type DbExecutor,
  getDb,
  queryMany,
  queryOne,
} from "./db/connection.ts";
import {
  canUserManageWorkspace,
  DEFAULT_WORKSPACE_ID,
  WorkspaceError,
} from "./workspaces.ts";

export const WORKSPACE_API_KEY_PREFIX = "sk_live_";

export type WorkspaceApiKeyRecord = {
  createdAt: number;
  createdBy: string | null;
  id: string;
  isActive: boolean;
  keyPrefix: string;
  lastUsedAt: number | null;
  name: string;
  workspaceId: string;
};

export type AuthenticatedWorkspaceApiKey = {
  apiKeyId: string;
  createdBy: string;
  keyPrefix: string;
  name: string;
  userId: string;
  workspaceId: string;
};

export const createWorkspaceApiKeySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Informe um nome com pelo menos 2 caracteres.")
    .max(80, "O nome pode ter no máximo 80 caracteres."),
});

export function hashWorkspaceApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey).digest("hex");
}

export function generateWorkspaceApiKey(): {
  keyHash: string;
  keyPrefix: string;
  token: string;
} {
  const token = `${WORKSPACE_API_KEY_PREFIX}${randomBytes(24).toString("hex")}`;
  return {
    keyHash: hashWorkspaceApiKey(token),
    keyPrefix: token.slice(0, 12),
    token,
  };
}

export function readBearerApiKey(headers: Headers): string | null {
  const authorization = headers.get("authorization");
  if (!authorization) {
    return null;
  }

  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  const token = match?.[1]?.trim();

  return token || null;
}

/**
 * Authenticates `Authorization: Bearer <API_KEY>` against `api_keys` (SHA-256),
 * verifies `is_active = true` and not revoked/expired, updates `last_used_at`,
 * and returns the authorized `workspaceId` and owning `userId`.
 */
export async function authenticateWorkspaceApiKey(
  request: Request,
  database: DbExecutor = getDb(),
): Promise<AuthenticatedWorkspaceApiKey | null> {
  const token = readBearerApiKey(request.headers);

  if (!token || token.length < 16 || token.length > 256) {
    return null;
  }

  const keyHash = hashWorkspaceApiKey(token);
  const now = Math.floor(Date.now() / 1000);

  const row = await queryOne<{
    createdBy: string | null;
    id: string;
    keyPrefix: string;
    name: string;
    userId: string;
    workspaceId: string | null;
  }>(
    database,
    `
      SELECT
        id,
        name,
        COALESCE(key_prefix, prefix) AS "keyPrefix",
        user_id AS "userId",
        created_by AS "createdBy",
        workspace_id AS "workspaceId"
      FROM api_keys
      WHERE key_hash = $1
        AND COALESCE(is_active, true) = true
        AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > $2)
      LIMIT 1
    `,
    [keyHash, now],
  );

  if (!row) {
    return null;
  }

  // Non-blocking last_used_at update.
  await database
    .query(`UPDATE api_keys SET last_used_at = $1 WHERE id = $2`, [now, row.id])
    .catch(() => undefined);

  return {
    apiKeyId: row.id,
    createdBy: row.createdBy ?? row.userId,
    keyPrefix: row.keyPrefix,
    name: row.name,
    userId: row.userId,
    workspaceId: row.workspaceId ?? DEFAULT_WORKSPACE_ID,
  };
}

export async function listWorkspaceApiKeys(
  actorUserId: string,
  workspaceId: string,
  database: DbExecutor = getDb(),
): Promise<WorkspaceApiKeyRecord[]> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para visualizar chaves de API deste departamento.",
      403,
    );
  }

  const rows = await queryMany<WorkspaceApiKeyRecord>(
    database,
    `
      SELECT
        id,
        workspace_id AS "workspaceId",
        name,
        COALESCE(key_prefix, prefix) AS "keyPrefix",
        (is_active = true AND revoked_at IS NULL) AS "isActive",
        last_used_at AS "lastUsedAt",
        COALESCE(created_by, user_id) AS "createdBy",
        created_at AS "createdAt"
      FROM api_keys
      WHERE workspace_id = $1
      ORDER BY created_at DESC, id DESC
    `,
    [workspaceId],
  );

  return rows.map((row) => ({
    ...row,
    createdAt: Number(row.createdAt),
    lastUsedAt: row.lastUsedAt !== null ? Number(row.lastUsedAt) : null,
  }));
}

export async function createWorkspaceApiKey(
  actorUserId: string,
  workspaceId: string,
  rawInput: unknown,
  database: DbExecutor = getDb(),
): Promise<{ key: WorkspaceApiKeyRecord; token: string }> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para criar chaves de API neste departamento.",
      403,
    );
  }

  const parsed = createWorkspaceApiKeySchema.safeParse(rawInput);

  if (!parsed.success) {
    throw new WorkspaceError(
      parsed.error.issues[0]?.message ?? "Nome da chave inválido.",
      400,
    );
  }

  const id = `key_${randomUUID()}`;
  const now = Math.floor(Date.now() / 1000);
  const { keyHash, keyPrefix, token } = generateWorkspaceApiKey();

  await database.query(
    `
      INSERT INTO api_keys (
        id,
        user_id,
        company_id,
        workspace_id,
        name,
        prefix,
        key_prefix,
        key_hash,
        scope,
        is_active,
        created_by,
        created_at
      ) VALUES (
        $1,
        $2,
        (SELECT company_id FROM public.workspaces WHERE id = $3 LIMIT 1),
        $3,
        $4,
        $5,
        $5,
        $6,
        'write',
        true,
        $2,
        $7
      )
    `,
    [id, actorUserId, workspaceId, parsed.data.name, keyPrefix, keyHash, now],
  );

  return {
    key: {
      createdAt: now,
      createdBy: actorUserId,
      id,
      isActive: true,
      keyPrefix,
      lastUsedAt: null,
      name: parsed.data.name,
      workspaceId,
    },
    token,
  };
}

export async function revokeWorkspaceApiKey(
  actorUserId: string,
  workspaceId: string,
  keyId: string,
  database: DbExecutor = getDb(),
): Promise<void> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para revogar chaves de API deste departamento.",
      403,
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const result = await database.query(
    `
      UPDATE api_keys
      SET is_active = false, revoked_at = COALESCE(revoked_at, $1)
      WHERE id = $2 AND workspace_id = $3
    `,
    [now, keyId, workspaceId],
  );

  if (!result.rowCount) {
    throw new WorkspaceError("Chave de API não encontrada.", 404);
  }
}

export async function deleteWorkspaceApiKey(
  actorUserId: string,
  workspaceId: string,
  keyId: string,
  database: DbExecutor = getDb(),
): Promise<void> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para excluir chaves de API deste departamento.",
      403,
    );
  }

  const result = await database.query(
    `DELETE FROM api_keys WHERE id = $1 AND workspace_id = $2`,
    [keyId, workspaceId],
  );

  if (!result.rowCount) {
    throw new WorkspaceError("Chave de API não encontrada.", 404);
  }
}
