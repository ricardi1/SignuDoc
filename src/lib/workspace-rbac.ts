import { randomUUID } from "node:crypto";
import { z } from "zod";

import { isAdminUser } from "./auth/admin.ts";
import {
  getDb,
  queryMany,
  queryOne,
  type DbExecutor,
} from "./db/connection.ts";
import {
  DEFAULT_WORKSPACE_ROLES,
  sanitizeWorkspacePermissions,
  WORKSPACE_PERMISSIONS,
  type WorkspacePermission,
} from "./permissions.ts";
import { isMissingSchemaError } from "./settings.ts";
import { WorkspaceError } from "./workspaces.ts";

export type WorkspaceRoleRecord = {
  description: string | null;
  id: string;
  isSystem: boolean;
  memberCount: number;
  name: string;
  permissions: WorkspacePermission[];
  slug: string;
  workspaceId: string;
};

export const createWorkspaceRoleSchema = z.object({
  description: z.string().trim().max(240).nullable().optional(),
  name: z
    .string()
    .trim()
    .min(2, "Informe um nome com pelo menos 2 caracteres.")
    .max(80, "O nome pode ter no máximo 80 caracteres."),
  permissions: z
    .array(z.enum(WORKSPACE_PERMISSIONS))
    .min(1, "Selecione pelo menos uma permissão."),
});

export const updateWorkspaceRoleSchema = z.object({
  description: z.string().trim().max(240).nullable().optional(),
  name: z
    .string()
    .trim()
    .min(2, "Informe um nome com pelo menos 2 caracteres.")
    .max(80, "O nome pode ter no máximo 80 caracteres.")
    .optional(),
  permissions: z.array(z.enum(WORKSPACE_PERMISSIONS)).min(1).optional(),
});

function slugifyRoleName(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return base || "perfil";
}

/**
 * Ensures the 4 default roles (admin, manager, operator, auditor) exist for a workspace.
 */
export async function ensureDefaultWorkspaceRoles(
  workspaceId: string,
  database: DbExecutor = getDb(),
): Promise<void> {
  try {
    for (const seed of DEFAULT_WORKSPACE_ROLES) {
      const id = `wrole_${workspaceId}_${seed.slug}`;
      await database.query(
        `
          INSERT INTO public.workspace_roles (
            id, workspace_id, slug, name, description, permissions, is_system
          )
          VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
          ON CONFLICT (workspace_id, slug) DO NOTHING
        `,
        [
          id,
          workspaceId,
          seed.slug,
          seed.name,
          seed.description,
          JSON.stringify(seed.permissions),
          seed.isSystem,
        ],
      );
    }
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return;
    }
    throw error;
  }
}

/**
 * Resolves the effective set of permissions a user holds in a workspace.
 * - Global Super-Admin (`user.role = 'admin'`) always has all permissions.
 * - Otherwise reads `workspace_roles.permissions` via `workspace_members.role_id`,
 *   falling back cleanly to legacy `workspace_members.role` (`admin` -> all, `member` -> operator).
 */
export async function getUserWorkspacePermissions(
  userId: string,
  workspaceId: string,
  database: DbExecutor = getDb(),
): Promise<Set<WorkspacePermission>> {
  if (await isAdminUser(userId, database)) {
    return new Set(WORKSPACE_PERMISSIONS);
  }

  try {
    const row = await queryOne<{
      legacyRole: string;
      permissions: unknown;
      roleId: string | null;
    }>(
      database,
      `
        SELECT
          wm.role AS "legacyRole",
          wm.role_id AS "roleId",
          wr.permissions
        FROM public.workspace_members wm
        LEFT JOIN public.workspace_roles wr ON wr.id = wm.role_id
        WHERE wm.workspace_id = $1 AND wm.user_id = $2
        LIMIT 1
      `,
      [workspaceId, userId],
    );

    if (!row) {
      return new Set();
    }

    if (row.roleId && Array.isArray(row.permissions) && row.permissions.length > 0) {
      return new Set(sanitizeWorkspacePermissions(row.permissions));
    }

    if (row.legacyRole === "admin") {
      return new Set(WORKSPACE_PERMISSIONS);
    }

    const operatorSeed = DEFAULT_WORKSPACE_ROLES.find(
      (role) => role.slug === "operator",
    );
    return new Set(operatorSeed?.permissions ?? []);
  } catch (error) {
    const pgErr = error as {
      code?: string;
      detail?: string;
      message?: string;
      stack?: string;
    };
    console.error("[workspace-rbac] falha ao resolver permissões do workspace:", {
      code: pgErr?.code,
      detail: pgErr?.detail,
      message: pgErr?.message ?? String(error),
      stack: pgErr?.stack,
      userId,
      workspaceId,
    });

    if (isMissingSchemaError(error)) {
      try {
        const fallback = await queryOne<{ role: string }>(
          database,
          `SELECT role FROM public.workspace_members WHERE workspace_id = $1 AND user_id = $2 LIMIT 1`,
          [workspaceId, userId],
        );
        if (!fallback) {
          return new Set();
        }
        if (fallback.role === "admin") {
          return new Set(WORKSPACE_PERMISSIONS);
        }
        const operatorSeed = DEFAULT_WORKSPACE_ROLES.find(
          (role) => role.slug === "operator",
        );
        return new Set(operatorSeed?.permissions ?? []);
      } catch (fallbackErr) {
        const fallbackPgErr = fallbackErr as {
          code?: string;
          detail?: string;
          message?: string;
        };
        console.error(
          "[workspace-rbac] falha no fallback legado de workspace_members:",
          {
            code: fallbackPgErr?.code,
            detail: fallbackPgErr?.detail,
            message: fallbackPgErr?.message ?? String(fallbackErr),
          },
        );
        return new Set();
      }
    }

    throw error;
  }
}

export async function hasWorkspacePermission(
  userId: string,
  workspaceId: string,
  permission: WorkspacePermission,
  database: DbExecutor = getDb(),
): Promise<boolean> {
  const permissions = await getUserWorkspacePermissions(
    userId,
    workspaceId,
    database,
  );
  return permissions.has(permission);
}

export async function requireWorkspacePermission(
  userId: string,
  workspaceId: string,
  permission: WorkspacePermission,
  database: DbExecutor = getDb(),
): Promise<void> {
  const allowed = await hasWorkspacePermission(
    userId,
    workspaceId,
    permission,
    database,
  );
  if (!allowed) {
    throw new WorkspaceError(
      "Você não tem permissão para realizar esta ação neste workspace.",
      403,
    );
  }
}

export async function listWorkspaceRoles(
  actorUserId: string,
  workspaceId: string,
  database: DbExecutor = getDb(),
): Promise<WorkspaceRoleRecord[]> {
  await requireWorkspacePermission(
    actorUserId,
    workspaceId,
    "workspace.members",
    database,
  );
  await ensureDefaultWorkspaceRoles(workspaceId, database);

  const rows = await queryMany<{
    description: string | null;
    id: string;
    isSystem: boolean;
    memberCount: number;
    name: string;
    permissions: unknown;
    slug: string;
    workspaceId: string;
  }>(
    database,
    `
      SELECT
        r.id,
        r.workspace_id AS "workspaceId",
        r.slug,
        r.name,
        r.description,
        r.permissions,
        r.is_system AS "isSystem",
        COUNT(m.user_id)::int AS "memberCount"
      FROM public.workspace_roles r
      LEFT JOIN public.workspace_members m ON m.role_id = r.id
      WHERE r.workspace_id = $1
      GROUP BY r.id
      ORDER BY r.is_system DESC, r.name ASC
    `,
    [workspaceId],
  );

  return rows.map((row) => ({
    ...row,
    memberCount: Number(row.memberCount ?? 0),
    permissions: sanitizeWorkspacePermissions(row.permissions),
  }));
}

export async function createWorkspaceRole(
  actorUserId: string,
  workspaceId: string,
  rawInput: unknown,
  database: DbExecutor = getDb(),
): Promise<WorkspaceRoleRecord> {
  await requireWorkspacePermission(
    actorUserId,
    workspaceId,
    "workspace.members",
    database,
  );

  const parsed = createWorkspaceRoleSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new WorkspaceError(
      parsed.error.issues[0]?.message ?? "Dados do perfil inválidos.",
      400,
    );
  }

  const baseSlug = slugifyRoleName(parsed.data.name);
  let slug = baseSlug;
  let suffix = 2;
  while (
    await queryOne<{ id: string }>(
      database,
      `SELECT id FROM public.workspace_roles WHERE workspace_id = $1 AND slug = $2 LIMIT 1`,
      [workspaceId, slug],
    )
  ) {
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  const id = `wrole_${randomUUID()}`;
  const permissions = sanitizeWorkspacePermissions(parsed.data.permissions);

  await database.query(
    `
      INSERT INTO public.workspace_roles (
        id, workspace_id, slug, name, description, permissions, is_system
      ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, false)
    `,
    [
      id,
      workspaceId,
      slug,
      parsed.data.name,
      parsed.data.description?.trim() || null,
      JSON.stringify(permissions),
    ],
  );

  return {
    description: parsed.data.description?.trim() || null,
    id,
    isSystem: false,
    memberCount: 0,
    name: parsed.data.name,
    permissions,
    slug,
    workspaceId,
  };
}

export async function updateWorkspaceRole(
  actorUserId: string,
  workspaceId: string,
  roleId: string,
  rawInput: unknown,
  database: DbExecutor = getDb(),
): Promise<WorkspaceRoleRecord> {
  await requireWorkspacePermission(
    actorUserId,
    workspaceId,
    "workspace.members",
    database,
  );

  const parsed = updateWorkspaceRoleSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new WorkspaceError(
      parsed.error.issues[0]?.message ?? "Dados do perfil inválidos.",
      400,
    );
  }

  const existing = await queryOne<{
    description: string | null;
    id: string;
    isSystem: boolean;
    name: string;
    permissions: unknown;
    slug: string;
    workspaceId: string;
  }>(
    database,
    `
      SELECT
        id,
        workspace_id AS "workspaceId",
        slug,
        name,
        description,
        permissions,
        is_system AS "isSystem"
      FROM public.workspace_roles
      WHERE id = $1 AND workspace_id = $2
      LIMIT 1
    `,
    [roleId, workspaceId],
  );

  if (!existing) {
    throw new WorkspaceError("Perfil não encontrado.", 404);
  }

  const nextName = parsed.data.name ?? existing.name;
  const nextDescription =
    parsed.data.description !== undefined
      ? parsed.data.description?.trim() || null
      : existing.description;
  const nextPermissions = existing.isSystem
    ? [...WORKSPACE_PERMISSIONS]
    : parsed.data.permissions !== undefined
      ? sanitizeWorkspacePermissions(parsed.data.permissions)
      : sanitizeWorkspacePermissions(existing.permissions);

  await database.query(
    `
      UPDATE public.workspace_roles
      SET name = $1, description = $2, permissions = $3::jsonb, updated_at = now()
      WHERE id = $4 AND workspace_id = $5
    `,
    [
      nextName,
      nextDescription,
      JSON.stringify(nextPermissions),
      roleId,
      workspaceId,
    ],
  );

  // Sync legacy workspace_members.role column for members of this role
  const legacyRole = nextPermissions.includes("workspace.members")
    ? "admin"
    : "member";
  await database.query(
    `UPDATE public.workspace_members SET role = $1 WHERE workspace_id = $2 AND role_id = $3`,
    [legacyRole, workspaceId, roleId],
  );

  const countRow = await queryOne<{ count: number }>(
    database,
    `SELECT COUNT(*)::int AS count FROM public.workspace_members WHERE role_id = $1`,
    [roleId],
  );

  return {
    description: nextDescription,
    id: existing.id,
    isSystem: existing.isSystem,
    memberCount: Number(countRow?.count ?? 0),
    name: nextName,
    permissions: nextPermissions,
    slug: existing.slug,
    workspaceId: existing.workspaceId,
  };
}

export async function deleteWorkspaceRole(
  actorUserId: string,
  workspaceId: string,
  roleId: string,
  database: DbExecutor = getDb(),
): Promise<void> {
  await requireWorkspacePermission(
    actorUserId,
    workspaceId,
    "workspace.members",
    database,
  );

  const existing = await queryOne<{
    id: string;
    isSystem: boolean;
    memberCount: number;
  }>(
    database,
    `
      SELECT
        r.id,
        r.is_system AS "isSystem",
        COUNT(m.user_id)::int AS "memberCount"
      FROM public.workspace_roles r
      LEFT JOIN public.workspace_members m ON m.role_id = r.id
      WHERE r.id = $1 AND r.workspace_id = $2
      GROUP BY r.id
      LIMIT 1
    `,
    [roleId, workspaceId],
  );

  if (!existing) {
    throw new WorkspaceError("Perfil não encontrado.", 404);
  }

  if (existing.isSystem) {
    throw new WorkspaceError(
      "O perfil padrão do sistema não pode ser excluído.",
      400,
    );
  }

  if (Number(existing.memberCount) > 0) {
    throw new WorkspaceError(
      "Reatribua os membros vinculados a este perfil antes de excluí-lo.",
      409,
    );
  }

  await database.query(
    `DELETE FROM public.workspace_roles WHERE id = $1 AND workspace_id = $2`,
    [roleId, workspaceId],
  );
}

export async function assignWorkspaceMemberRole(
  actorUserId: string,
  workspaceId: string,
  targetUserId: string,
  roleId: string,
  database: DbExecutor = getDb(),
): Promise<{ legacyRole: "admin" | "member"; roleId: string }> {
  await requireWorkspacePermission(
    actorUserId,
    workspaceId,
    "workspace.members",
    database,
  );

  const targetRole = await queryOne<{
    id: string;
    permissions: unknown;
  }>(
    database,
    `SELECT id, permissions FROM public.workspace_roles WHERE id = $1 AND workspace_id = $2 LIMIT 1`,
    [roleId, workspaceId],
  );

  if (!targetRole) {
    throw new WorkspaceError("Perfil de acesso não encontrado.", 404);
  }

  const targetPerms = sanitizeWorkspacePermissions(targetRole.permissions);
  const nextLegacyRole: "admin" | "member" = targetPerms.includes(
    "workspace.members",
  )
    ? "admin"
    : "member";

  // Prevent demoting the last admin of the workspace
  if (nextLegacyRole !== "admin") {
    const currentMember = await queryOne<{ role: string }>(
      database,
      `SELECT role FROM public.workspace_members WHERE workspace_id = $1 AND user_id = $2 LIMIT 1`,
      [workspaceId, targetUserId],
    );

    if (currentMember?.role === "admin") {
      const adminCount = await queryOne<{ count: number }>(
        database,
        `SELECT COUNT(*)::int AS count FROM public.workspace_members WHERE workspace_id = $1 AND role = 'admin'`,
        [workspaceId],
      );
      if (Number(adminCount?.count ?? 0) <= 1) {
        throw new WorkspaceError(
          "Não é possível rebaixar o último administrador do workspace.",
          409,
        );
      }
    }
  }

  const updated = await database.query(
    `
      UPDATE public.workspace_members
      SET role_id = $1, role = $2
      WHERE workspace_id = $3 AND user_id = $4
    `,
    [targetRole.id, nextLegacyRole, workspaceId, targetUserId],
  );

  if (!updated.rowCount) {
    throw new WorkspaceError("Membro não encontrado neste workspace.", 404);
  }

  return { legacyRole: nextLegacyRole, roleId: targetRole.id };
}
