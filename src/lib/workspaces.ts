import { randomUUID } from "node:crypto";
import { z } from "zod";

import { isAdminUser } from "./auth/admin.ts";
import { DEFAULT_WORKSPACE_ROLES } from "./permissions.ts";
import { BRAND_LOGO_PATH } from "./branding.ts";
import {
  type DbExecutor,
  type DbPool,
  getDb,
  queryMany,
  queryOne,
  withTransaction,
} from "./db/connection.ts";

export const ACTIVE_WORKSPACE_COOKIE = "signudoc_workspace_id";
export const DEFAULT_WORKSPACE_SLUG = "educacional";
export const DEFAULT_WORKSPACE_ID = "ws_educacional";

export type WorkspaceRole = "admin" | "member";

export type WorkspaceSummary = {
  brandColor?: string | null;
  companyCnpj?: string | null;
  companyId?: string | null;
  companyLogoUrl?: string | null;
  companyName?: string | null;
  companySlug?: string | null;
  description: string | null;
  id: string;
  logoUrl?: string | null;
  memberRole: WorkspaceRole | null;
  name: string;
  slug: string;
};

export type ManagedWorkspaceRecord = WorkspaceSummary & {
  createdAt: number;
  envelopeCount: number;
  memberCount: number;
};

export type WorkspaceMemberRecord = {
  createdAt: number;
  email: string;
  name: string;
  role: WorkspaceRole;
  userId: string;
};

export type WorkspaceUserOption = {
  email: string;
  id: string;
  name: string;
};

export type ActiveWorkspaceContext = {
  activeWorkspace: WorkspaceSummary;
  isGlobalAdmin: boolean;
  workspaces: WorkspaceSummary[];
};

export class WorkspaceError extends Error {
  readonly details?: Record<string, unknown>;
  readonly statusCode: number;

  constructor(
    message: string,
    statusCode: number,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "WorkspaceError";
    this.statusCode = statusCode;
    this.details = details;
  }
}

export const workspaceRoleSchema = z.enum(["admin", "member"]);

const WORKSPACE_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const workspaceSlugFieldSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "O slug deve ter pelo menos 2 caracteres.")
  .max(64, "O slug pode ter no máximo 64 caracteres.")
  .regex(
    WORKSPACE_SLUG_REGEX,
    "O slug deve conter apenas letras minúsculas (a-z), números (0-9) e hífens.",
  );

export const createWorkspaceSchema = z.object({
  description: z
    .string()
    .trim()
    .max(240, "A descrição pode ter no máximo 240 caracteres.")
    .nullable()
    .optional(),
  name: z
    .string()
    .trim()
    .min(2, "Informe um nome com pelo menos 2 caracteres.")
    .max(80, "O nome pode ter no máximo 80 caracteres."),
  slug: workspaceSlugFieldSchema.optional().or(z.literal("")),
});

export const updateWorkspaceSchema = z
  .object({
    description: z
      .string()
      .trim()
      .max(240, "A descrição pode ter no máximo 240 caracteres.")
      .nullable()
      .optional(),
    name: z
      .string()
      .trim()
      .min(2, "Informe um nome com pelo menos 2 caracteres.")
      .max(80, "O nome pode ter no máximo 80 caracteres.")
      .optional(),
    slug: workspaceSlugFieldSchema.optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.slug !== undefined ||
      value.description !== undefined,
    { message: "Informe um nome, slug ou descrição para atualizar." },
  );

export const addWorkspaceMemberSchema = z.object({
  role: workspaceRoleSchema.default("member"),
  userId: z.string().trim().min(1, "Selecione um usuário."),
});

export const updateWorkspaceMemberSchema = z.object({
  role: workspaceRoleSchema,
});

function slugifyWorkspaceName(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  return base || "departamento";
}

async function generateUniqueWorkspaceSlug(
  name: string,
  database: DbExecutor,
): Promise<string> {
  const base = slugifyWorkspaceName(name);
  let candidate = base;
  let suffix = 2;

  while (true) {
    const existing = await queryOne<{ id: string }>(
      database,
      `SELECT id FROM workspaces WHERE slug = $1 LIMIT 1`,
      [candidate],
    );

    if (!existing) {
      return candidate;
    }

    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
}

export async function ensureDefaultWorkspace(
  database: DbExecutor = getDb(),
): Promise<WorkspaceSummary> {
  const existing = await queryOne<WorkspaceSummary>(
    database,
    `
      SELECT
        id,
        name,
        slug,
        description,
        NULL::text AS "memberRole"
      FROM workspaces
      WHERE slug IN ($1, 'geral')
      ORDER BY (slug = $1) DESC
      LIMIT 1
    `,
    [DEFAULT_WORKSPACE_SLUG],
  );

  if (existing) {
    return existing;
  }

  const created = await queryOne<WorkspaceSummary>(
    database,
    `
      INSERT INTO workspaces (id, name, slug, description)
      VALUES ($1, 'Educacional', $2, 'Workspace padrão educacional (retrocompatível)')
      ON CONFLICT (slug) DO UPDATE SET name = workspaces.name
      RETURNING id, name, slug, description, NULL::text AS "memberRole"
    `,
    [DEFAULT_WORKSPACE_ID, DEFAULT_WORKSPACE_SLUG],
  );

  if (!created) {
    throw new WorkspaceError(
      "Não foi possível inicializar o departamento padrão.",
      500,
    );
  }

  return created;
}

export async function resolveDefaultWorkspaceId(
  database: DbExecutor = getDb(),
): Promise<string> {
  const ws = await ensureDefaultWorkspace(database);
  return ws.id;
}

export async function resolveWorkspaceBySlug(
  slug: string,
  database: DbExecutor = getDb(),
): Promise<WorkspaceSummary | null> {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  return (
    (await queryOne<WorkspaceSummary>(
      database,
      `
        SELECT
          id,
          name,
          slug,
          description,
          NULL::text AS "memberRole"
        FROM workspaces
        WHERE slug = $1
        LIMIT 1
      `,
      [normalized],
    )) ?? null
  );
}

export async function ensureUserWorkspaceMembership(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<void> {
  const existing = await queryOne<{ workspaceId: string }>(
    database,
    `
      SELECT workspace_id AS "workspaceId"
      FROM workspace_members
      WHERE user_id = $1
      LIMIT 1
    `,
    [userId],
  );

  if (existing) {
    return;
  }

  const [defaultWorkspace, globalAdmin] = await Promise.all([
    ensureDefaultWorkspace(database),
    isAdminUser(userId, database),
  ]);

  await database.query(
    `
      INSERT INTO workspace_members (workspace_id, user_id, role)
      VALUES ($1, $2, $3)
      ON CONFLICT (workspace_id, user_id) DO NOTHING
    `,
    [defaultWorkspace.id, userId, globalAdmin ? "admin" : "member"],
  );
}

async function attachWorkspaceBranding<T extends WorkspaceSummary>(
  workspaces: T[],
  database: DbExecutor,
): Promise<T[]> {
  if (workspaces.length === 0) {
    return workspaces;
  }

  try {
    const ids = workspaces.map((w) => w.id);
    const rows = await queryMany<{
      brandColor: string | null;
      logoHash: string | null;
      workspaceId: string;
    }>(
      database,
      `
        SELECT
          workspace_id AS "workspaceId",
          brand_color AS "brandColor",
          logo_hash AS "logoHash"
        FROM workspace_settings
        WHERE workspace_id = ANY($1::text[])
      `,
      [ids],
    );

    const byId = new Map(rows.map((row) => [row.workspaceId, row]));
    return workspaces.map((workspace) => {
      const meta = byId.get(workspace.id);
      if (!meta) {
        return {
          ...workspace,
          brandColor: null,
          logoUrl: null,
        };
      }

      return {
        ...workspace,
        brandColor: meta.brandColor?.trim() || null,
        logoUrl: meta.logoHash
          ? `${BRAND_LOGO_PATH}?workspaceId=${encodeURIComponent(workspace.id)}&v=${encodeURIComponent(meta.logoHash)}`
          : null,
      };
    });
  } catch {
    // Table may not exist yet on legacy/test databases
    return workspaces;
  }
}

export async function listAccessibleWorkspacesForUser(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<{ isGlobalAdmin: boolean; workspaces: WorkspaceSummary[] }> {
  const globalAdmin = await isAdminUser(userId, database);

  if (globalAdmin) {
    await ensureDefaultWorkspace(database);
    const rows = await queryMany<WorkspaceSummary>(
      database,
      `
        SELECT
          w.id,
          w.name,
          w.slug,
          w.description,
          w.company_id AS "companyId",
          c.name AS "companyName",
          c.slug AS "companySlug",
          c.cnpj AS "companyCnpj",
          c.logo_url AS "companyLogoUrl",
          COALESCE(wm.role, 'admin') AS "memberRole"
        FROM workspaces w
        LEFT JOIN public.companies c ON c.id = w.company_id
        LEFT JOIN workspace_members wm
          ON wm.workspace_id = w.id AND wm.user_id = $1
        WHERE COALESCE(w.active, true) = true
          AND (c.id IS NULL OR COALESCE(c.active, true) = true)
        ORDER BY (c.slug = 'default') DESC, lower(COALESCE(c.name, '')) ASC, (w.slug = $2) DESC, lower(w.name) ASC, w.created_at ASC
      `,
      [userId, DEFAULT_WORKSPACE_SLUG],
    );

    return {
      isGlobalAdmin: true,
      workspaces: await attachWorkspaceBranding(rows, database),
    };
  }

  await ensureUserWorkspaceMembership(userId, database);

  const rows = await queryMany<WorkspaceSummary>(
    database,
    `
      SELECT DISTINCT
        w.id,
        w.name,
        w.slug,
        w.description,
        w.company_id AS "companyId",
        c.name AS "companyName",
        c.slug AS "companySlug",
        c.cnpj AS "companyCnpj",
        c.logo_url AS "companyLogoUrl",
        CASE
          WHEN cm.role = 'company_admin' THEN 'admin'
          ELSE COALESCE(wm.role, 'member')
        END AS "memberRole"
      FROM workspaces w
      LEFT JOIN public.companies c ON c.id = w.company_id
      LEFT JOIN public.company_members cm
        ON cm.company_id = w.company_id AND cm.user_id = $1
      LEFT JOIN workspace_members wm
        ON wm.workspace_id = w.id AND wm.user_id = $1
      WHERE (cm.user_id IS NOT NULL OR wm.user_id IS NOT NULL)
        AND COALESCE(w.active, true) = true
        AND (c.id IS NULL OR COALESCE(c.active, true) = true)
      ORDER BY (c.slug = 'default') DESC, lower(COALESCE(c.name, '')) ASC, (w.slug = $2) DESC, lower(w.name) ASC, w.created_at ASC
    `,
    [userId, DEFAULT_WORKSPACE_SLUG],
  );

  return {
    isGlobalAdmin: false,
    workspaces: await attachWorkspaceBranding(rows, database),
  };
}

export async function resolveActiveWorkspaceForUser(
  userId: string,
  requestedWorkspaceId?: string | null,
  database: DbExecutor = getDb(),
): Promise<ActiveWorkspaceContext> {
  const { isGlobalAdmin, workspaces } = await listAccessibleWorkspacesForUser(
    userId,
    database,
  );

  if (workspaces.length === 0) {
    const fallback = await ensureDefaultWorkspace(database);
    return {
      activeWorkspace: fallback,
      isGlobalAdmin,
      workspaces: [fallback],
    };
  }

  const trimmed = requestedWorkspaceId?.trim() || "";
  const matched = trimmed
    ? workspaces.find((workspace) => workspace.id === trimmed)
    : undefined;

  return {
    activeWorkspace: matched ?? workspaces[0],
    isGlobalAdmin,
    workspaces,
  };
}

export async function canUserAccessWorkspace(
  userId: string,
  workspaceId: string | null | undefined,
  database: DbExecutor = getDb(),
): Promise<boolean> {
  if (!workspaceId) {
    return true;
  }

  if (await isAdminUser(userId, database)) {
    return true;
  }

  const membership = await queryOne<{ workspaceId: string }>(
    database,
    `
      SELECT workspace_id AS "workspaceId"
      FROM workspace_members
      WHERE workspace_id = $1 AND user_id = $2
      LIMIT 1
    `,
    [workspaceId, userId],
  );

  return Boolean(membership);
}

export async function assertUserCanAccessWorkspace(
  userId: string,
  workspaceId: string | null | undefined,
  database: DbExecutor = getDb(),
): Promise<void> {
  const allowed = await canUserAccessWorkspace(userId, workspaceId, database);

  if (!allowed) {
    throw new WorkspaceError(
      "Você não tem permissão para acessar recursos deste departamento.",
      403,
    );
  }
}

export async function canUserManageWorkspace(
  userId: string,
  workspaceId: string,
  database: DbExecutor = getDb(),
): Promise<boolean> {
  if (await isAdminUser(userId, database)) {
    return true;
  }

  const membership = await queryOne<{ role: WorkspaceRole }>(
    database,
    `
      SELECT role
      FROM workspace_members
      WHERE workspace_id = $1 AND user_id = $2
      LIMIT 1
    `,
    [workspaceId, userId],
  );

  if (membership?.role === "admin") {
    return true;
  }

  try {
    const companyAdmin = await queryOne<{ role: string }>(
      database,
      `
        SELECT cm.role
        FROM public.workspaces w
        JOIN public.company_members cm
          ON cm.company_id = w.company_id AND cm.user_id = $2
        WHERE w.id = $1
        LIMIT 1
      `,
      [workspaceId, userId],
    );
    return companyAdmin?.role === "company_admin";
  } catch {
    return false;
  }
}

export async function isAnyWorkspaceAdmin(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<boolean> {
  if (await isAdminUser(userId, database)) {
    return true;
  }

  const row = await queryOne<{ workspaceId: string }>(
    database,
    `
      SELECT workspace_id AS "workspaceId"
      FROM workspace_members
      WHERE user_id = $1 AND role = 'admin'
      LIMIT 1
    `,
    [userId],
  );

  return Boolean(row);
}

export async function listManageableWorkspacesForUser(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<{
  isGlobalAdmin: boolean;
  workspaces: ManagedWorkspaceRecord[];
}> {
  const globalAdmin = await isAdminUser(userId, database);

  if (globalAdmin) {
    await ensureDefaultWorkspace(database);
    const rows = await queryMany<ManagedWorkspaceRecord>(
      database,
      `
        SELECT
          w.id,
          w.name,
          w.slug,
          w.description,
          w.created_at AS "createdAt",
          COALESCE(wm_self.role, 'admin') AS "memberRole",
          (SELECT COUNT(*)::int FROM workspace_members wm WHERE wm.workspace_id = w.id) AS "memberCount",
          (SELECT COUNT(*)::int FROM envelopes e WHERE e.workspace_id = w.id) AS "envelopeCount"
        FROM workspaces w
        LEFT JOIN workspace_members wm_self
          ON wm_self.workspace_id = w.id AND wm_self.user_id = $1
        ORDER BY (w.slug = $2) DESC, lower(w.name) ASC, w.created_at ASC
      `,
      [userId, DEFAULT_WORKSPACE_SLUG],
    );

    const enriched = await attachWorkspaceBranding(rows, database);
    return { isGlobalAdmin: true, workspaces: enriched };
  }

  const rows = await queryMany<ManagedWorkspaceRecord>(
    database,
    `
      SELECT
        w.id,
        w.name,
        w.slug,
        w.description,
        w.created_at AS "createdAt",
        wm_self.role AS "memberRole",
        (SELECT COUNT(*)::int FROM workspace_members wm WHERE wm.workspace_id = w.id) AS "memberCount",
        (SELECT COUNT(*)::int FROM envelopes e WHERE e.workspace_id = w.id) AS "envelopeCount"
      FROM workspace_members wm_self
      JOIN workspaces w ON w.id = wm_self.workspace_id
      WHERE wm_self.user_id = $1 AND wm_self.role = 'admin'
      ORDER BY (w.slug = $2) DESC, lower(w.name) ASC, w.created_at ASC
    `,
    [userId, DEFAULT_WORKSPACE_SLUG],
  );

  const enriched = await attachWorkspaceBranding(rows, database);
  return { isGlobalAdmin: false, workspaces: enriched };
}

export async function createWorkspace(
  actorUserId: string,
  rawInput: unknown,
  database: DbPool = getDb(),
): Promise<ManagedWorkspaceRecord> {
  if (!(await isAdminUser(actorUserId, database))) {
    throw new WorkspaceError(
      "Apenas administradores globais podem criar empresas.",
      403,
    );
  }

  const parsed = createWorkspaceSchema.safeParse(rawInput);

  if (!parsed.success) {
    throw new WorkspaceError(
      parsed.error.issues[0]?.message ?? "Dados da empresa inválidos.",
      400,
    );
  }

  const name = parsed.data.name;
  const requestedSlug = parsed.data.slug?.trim() || null;
  const description = parsed.data.description?.trim() || null;

  return withTransaction(async (tx) => {
    let slug: string;
    if (requestedSlug) {
      const conflict = await queryOne<{ id: string }>(
        tx,
        `SELECT id FROM workspaces WHERE slug = $1 LIMIT 1`,
        [requestedSlug],
      );
      if (conflict) {
        throw new WorkspaceError(
          `Já existe uma empresa cadastrada com o slug "${requestedSlug}".`,
          409,
        );
      }
      slug = requestedSlug;
    } else {
      slug = await generateUniqueWorkspaceSlug(name, tx);
    }

    const id = `ws_${randomUUID()}`;
    const now = Math.floor(Date.now() / 1000);

    // 1. Insert workspace
    await tx.query(
      `
        INSERT INTO workspaces (id, name, slug, description, created_at)
        VALUES ($1, $2, $3, $4, $5)
      `,
      [id, name, slug, description, now],
    );

    // 2. Create initial workspace_settings record with organization_name
    await tx.query(
      `
        INSERT INTO public.workspace_settings (workspace_id, organization_name)
        VALUES ($1, $2)
        ON CONFLICT (workspace_id) DO NOTHING
      `,
      [id, name],
    );

    // 3. Seed the 4 default RBAC roles for the new workspace
    for (const seed of DEFAULT_WORKSPACE_ROLES) {
      await tx.query(
        `
          INSERT INTO public.workspace_roles (
            id, workspace_id, slug, name, description, permissions, is_system
          ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
          ON CONFLICT (workspace_id, slug) DO NOTHING
        `,
        [
          `wrole_${id}_${seed.slug}`,
          id,
          seed.slug,
          seed.name,
          seed.description,
          JSON.stringify(seed.permissions),
          seed.isSystem,
        ],
      );
    }

    // 4. Bind creator Super-Admin in workspace_members with role='admin' and admin role_id
    await tx.query(
      `
        INSERT INTO workspace_members (workspace_id, user_id, role, role_id, created_at)
        VALUES ($1, $2, 'admin', $3, $4)
        ON CONFLICT (workspace_id, user_id) DO UPDATE
        SET role = 'admin', role_id = EXCLUDED.role_id
      `,
      [id, actorUserId, `wrole_${id}_admin`, now],
    );

    return {
      brandColor: null,
      createdAt: now,
      description,
      envelopeCount: 0,
      id,
      logoUrl: null,
      memberCount: 1,
      memberRole: "admin",
      name,
      slug,
    };
  }, database);
}

export async function updateWorkspace(
  actorUserId: string,
  workspaceId: string,
  rawInput: unknown,
  database: DbExecutor = getDb(),
): Promise<ManagedWorkspaceRecord> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para editar esta empresa.",
      403,
    );
  }

  const parsed = updateWorkspaceSchema.safeParse(rawInput);

  if (!parsed.success) {
    throw new WorkspaceError(
      parsed.error.issues[0]?.message ?? "Dados da empresa inválidos.",
      400,
    );
  }

  const existing = await queryOne<{
    description: string | null;
    id: string;
    name: string;
    slug: string;
  }>(
    database,
    `SELECT id, name, slug, description FROM workspaces WHERE id = $1 LIMIT 1`,
    [workspaceId],
  );

  if (!existing) {
    throw new WorkspaceError("Empresa não encontrada.", 404);
  }

  const nextName = parsed.data.name ?? existing.name;
  const nextSlug = parsed.data.slug ?? existing.slug;
  const nextDescription =
    parsed.data.description === undefined
      ? existing.description
      : parsed.data.description?.trim() || null;

  if (nextSlug !== existing.slug) {
    const conflict = await queryOne<{ id: string }>(
      database,
      `SELECT id FROM workspaces WHERE slug = $1 AND id <> $2 LIMIT 1`,
      [nextSlug, workspaceId],
    );
    if (conflict) {
      throw new WorkspaceError(
        `Já existe outra empresa cadastrada com o slug "${nextSlug}".`,
        409,
      );
    }
  }

  await database.query(
    `
      UPDATE workspaces
      SET name = $1, slug = $2, description = $3
      WHERE id = $4
    `,
    [nextName, nextSlug, nextDescription, workspaceId],
  );

  const updated = await queryOne<ManagedWorkspaceRecord>(
    database,
    `
      SELECT
        w.id,
        w.name,
        w.slug,
        w.description,
        w.created_at AS "createdAt",
        COALESCE(wm_self.role, 'admin') AS "memberRole",
        (SELECT COUNT(*)::int FROM workspace_members wm WHERE wm.workspace_id = w.id) AS "memberCount",
        (SELECT COUNT(*)::int FROM envelopes e WHERE e.workspace_id = w.id) AS "envelopeCount"
      FROM workspaces w
      LEFT JOIN workspace_members wm_self
        ON wm_self.workspace_id = w.id AND wm_self.user_id = $2
      WHERE w.id = $1
    `,
    [workspaceId, actorUserId],
  );

  if (!updated) {
    throw new WorkspaceError("Empresa não encontrada.", 404);
  }

  const [enriched] = await attachWorkspaceBranding([updated], database);
  return enriched ?? updated;
}

export async function deleteWorkspace(
  actorUserId: string,
  workspaceId: string,
  options: { confirm?: boolean } = {},
  database: DbPool = getDb(),
): Promise<{ fallbackWorkspaceId: string; movedEnvelopes: number }> {
  if (!(await isAdminUser(actorUserId, database))) {
    throw new WorkspaceError(
      "Apenas administradores globais podem excluir departamentos.",
      403,
    );
  }

  return withTransaction(async (tx) => {
    const existing = await queryOne<{ id: string; name: string; slug: string }>(
      tx,
      `SELECT id, name, slug FROM workspaces WHERE id = $1 LIMIT 1`,
      [workspaceId],
    );

    if (!existing) {
      throw new WorkspaceError("Departamento não encontrado.", 404);
    }

    const totalRow = await queryOne<{ count: number }>(
      tx,
      `SELECT COUNT(*)::int AS count FROM workspaces`,
      [],
    );

    if ((totalRow?.count ?? 0) <= 1) {
      throw new WorkspaceError(
        "Não é possível excluir o único departamento do sistema.",
        400,
      );
    }

    const envCountRow = await queryOne<{ count: number }>(
      tx,
      `SELECT COUNT(*)::int AS count FROM envelopes WHERE workspace_id = $1`,
      [workspaceId],
    );
    const envelopeCount = envCountRow?.count ?? 0;

    if (envelopeCount > 0 && !options.confirm) {
      throw new WorkspaceError(
        `Este departamento ainda possui ${envelopeCount} ${envelopeCount === 1 ? "envelope" : "envelopes"}. Confirme a exclusão para movê-los para o departamento padrão antes de remover.`,
        409,
        {
          envelopeCount,
          requiresConfirmation: true,
        },
      );
    }

    const fallback = await queryOne<{ id: string }>(
      tx,
      `
        SELECT id
        FROM workspaces
        WHERE id <> $1
        ORDER BY (slug = $2) DESC, created_at ASC
        LIMIT 1
      `,
      [workspaceId, DEFAULT_WORKSPACE_SLUG],
    );

    if (!fallback) {
      throw new WorkspaceError(
        "Não é possível excluir o único departamento do sistema.",
        400,
      );
    }

    await tx.query(
      `UPDATE envelopes SET workspace_id = $1 WHERE workspace_id = $2`,
      [fallback.id, workspaceId],
    );
    await tx.query(
      `UPDATE templates SET workspace_id = $1 WHERE workspace_id = $2`,
      [fallback.id, workspaceId],
    );
    await tx.query(
      `UPDATE folders SET workspace_id = $1 WHERE workspace_id = $2`,
      [fallback.id, workspaceId],
    );
    await tx.query(
      `UPDATE tags SET workspace_id = $1 WHERE workspace_id = $2`,
      [fallback.id, workspaceId],
    );
    await tx.query(
      `UPDATE public_signing_links SET workspace_id = $1 WHERE workspace_id = $2`,
      [fallback.id, workspaceId],
    );

    await tx.query(`DELETE FROM workspaces WHERE id = $1`, [workspaceId]);

    return {
      fallbackWorkspaceId: fallback.id,
      movedEnvelopes: envelopeCount,
    };
  }, database);
}

export async function listWorkspaceMembers(
  actorUserId: string,
  workspaceId: string,
  database: DbExecutor = getDb(),
): Promise<{
  availableUsers: WorkspaceUserOption[];
  members: WorkspaceMemberRecord[];
}> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para gerenciar membros deste departamento.",
      403,
    );
  }

  const workspace = await queryOne<{ id: string }>(
    database,
    `SELECT id FROM workspaces WHERE id = $1 LIMIT 1`,
    [workspaceId],
  );

  if (!workspace) {
    throw new WorkspaceError("Departamento não encontrado.", 404);
  }

  const [members, availableUsers] = await Promise.all([
    queryMany<WorkspaceMemberRecord>(
      database,
      `
        SELECT
          wm.user_id AS "userId",
          u.name,
          u.email,
          wm.role,
          wm.created_at AS "createdAt"
        FROM workspace_members wm
        JOIN public."user" u ON u.id = wm.user_id
        WHERE wm.workspace_id = $1
        ORDER BY (wm.role = 'admin') DESC, lower(u.name) ASC, lower(u.email) ASC
      `,
      [workspaceId],
    ),
    queryMany<WorkspaceUserOption>(
      database,
      `
        SELECT
          u.id,
          u.name,
          u.email
        FROM public."user" u
        WHERE NOT EXISTS (
          SELECT 1
          FROM workspace_members wm
          WHERE wm.workspace_id = $1 AND wm.user_id = u.id
        )
        ORDER BY lower(u.name) ASC, lower(u.email) ASC
      `,
      [workspaceId],
    ),
  ]);

  return { availableUsers, members };
}

export async function addWorkspaceMember(
  actorUserId: string,
  workspaceId: string,
  rawInput: unknown,
  database: DbExecutor = getDb(),
): Promise<WorkspaceMemberRecord> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para adicionar membros neste departamento.",
      403,
    );
  }

  const parsed = addWorkspaceMemberSchema.safeParse(rawInput);

  if (!parsed.success) {
    throw new WorkspaceError(
      parsed.error.issues[0]?.message ?? "Dados do membro inválidos.",
      400,
    );
  }

  const targetUser = await queryOne<WorkspaceUserOption>(
    database,
    `SELECT id, name, email FROM public."user" WHERE id = $1 LIMIT 1`,
    [parsed.data.userId],
  );

  if (!targetUser) {
    throw new WorkspaceError("Usuário não encontrado.", 404);
  }

  const now = Math.floor(Date.now() / 1000);

  await database.query(
    `
      INSERT INTO workspace_members (workspace_id, user_id, role, created_at)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (workspace_id, user_id)
      DO UPDATE SET role = EXCLUDED.role
    `,
    [workspaceId, targetUser.id, parsed.data.role, now],
  );

  return {
    createdAt: now,
    email: targetUser.email,
    name: targetUser.name,
    role: parsed.data.role,
    userId: targetUser.id,
  };
}

export async function updateWorkspaceMemberRole(
  actorUserId: string,
  workspaceId: string,
  targetUserId: string,
  rawInput: unknown,
  database: DbExecutor = getDb(),
): Promise<void> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para alterar papéis neste departamento.",
      403,
    );
  }

  const parsed = updateWorkspaceMemberSchema.safeParse(rawInput);

  if (!parsed.success) {
    throw new WorkspaceError("Papel de departamento inválido.", 400);
  }

  const result = await database.query(
    `
      UPDATE workspace_members
      SET role = $1
      WHERE workspace_id = $2 AND user_id = $3
    `,
    [parsed.data.role, workspaceId, targetUserId],
  );

  if (!result.rowCount) {
    throw new WorkspaceError("Membro não encontrado neste departamento.", 404);
  }
}

export async function removeWorkspaceMember(
  actorUserId: string,
  workspaceId: string,
  targetUserId: string,
  database: DbExecutor = getDb(),
): Promise<void> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para remover membros deste departamento.",
      403,
    );
  }

  const result = await database.query(
    `
      DELETE FROM workspace_members
      WHERE workspace_id = $1 AND user_id = $2
    `,
    [workspaceId, targetUserId],
  );

  if (!result.rowCount) {
    throw new WorkspaceError("Membro não encontrado neste departamento.", 404);
  }
}
