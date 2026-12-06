import { randomUUID } from "node:crypto";
import { z } from "zod";

import { isAdminUser } from "./auth/admin.ts";
import { getAuth } from "./auth/server.ts";
import {
  type DbExecutor,
  type DbPool,
  getDb,
  queryMany,
  queryOne,
  withTransaction,
} from "./db/connection.ts";
import { ROLE_CHANGE_LOCK_ID } from "./people.ts";

export type UserAccessProfileType =
  | "admin_global"
  | "company_admin"
  | "department_access";

export type UserDisplayProfileKey =
  | "admin_global"
  | "company_admin"
  | "department_manager"
  | "operator";

export type ManagedCompanyOption = {
  active: boolean;
  cnpj: string | null;
  departments: Array<{
    active: boolean;
    id: string;
    name: string;
    slug: string;
  }>;
  id: string;
  name: string;
  slug: string;
};

export type UserDepartmentAssignment = {
  companyId: string;
  companyName: string;
  role: "admin" | "member";
  workspaceId: string;
  workspaceName: string;
};

export type UserCompanyAdminAssignment = {
  companyId: string;
  companyName: string;
};

export type ManagedUserRecord = {
  active: boolean;
  companyAdmins: UserCompanyAdminAssignment[];
  createdAt: string;
  departmentAssignments: UserDepartmentAssignment[];
  displayProfile: UserDisplayProfileKey;
  email: string;
  id: string;
  isGlobalAdmin: boolean;
  name: string;
  profileType: UserAccessProfileType;
};

export class UserManagementError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "UserManagementError";
    this.statusCode = statusCode;
  }
}

const departmentAssignmentInputSchema = z.object({
  role: z.enum(["admin", "member"]).default("member"),
  workspaceId: z.string().trim().min(1),
});

export const createManagedUserSchema = z.object({
  companyIds: z.array(z.string().trim().min(1)).default([]),
  departmentAssignments: z.array(departmentAssignmentInputSchema).default([]),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Informe um endereço de e-mail válido.")
    .max(160, "O e-mail pode ter no máximo 160 caracteres."),
  name: z
    .string()
    .trim()
    .min(2, "Informe o nome completo com pelo menos 2 caracteres.")
    .max(120, "O nome pode ter no máximo 120 caracteres."),
  password: z
    .string()
    .min(8, "A senha inicial deve ter pelo menos 8 caracteres.")
    .max(128, "A senha pode ter no máximo 128 caracteres."),
  profileType: z.enum([
    "admin_global",
    "company_admin",
    "department_access",
  ]),
});

export const updateManagedUserSchema = z.object({
  active: z.boolean().optional(),
  companyIds: z.array(z.string().trim().min(1)).optional(),
  departmentAssignments: z.array(departmentAssignmentInputSchema).optional(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Informe um endereço de e-mail válido.")
    .max(160, "O e-mail pode ter no máximo 160 caracteres.")
    .optional(),
  name: z
    .string()
    .trim()
    .min(2, "Informe o nome completo com pelo menos 2 caracteres.")
    .max(120, "O nome pode ter no máximo 120 caracteres.")
    .optional(),
  profileType: z
    .enum(["admin_global", "company_admin", "department_access"])
    .optional(),
});

export const resetManagedUserPasswordSchema = z.object({
  password: z
    .string()
    .min(8, "A nova senha deve ter pelo menos 8 caracteres.")
    .max(128, "A senha pode ter no máximo 128 caracteres."),
});

type ActorScope = {
  isGlobalAdmin: boolean;
  manageableCompanyIds: string[];
};

export async function resolveUserManagerScope(
  actorUserId: string,
  database: DbExecutor = getDb(),
): Promise<ActorScope> {
  const globalAdmin = await isAdminUser(actorUserId, database);
  if (globalAdmin) {
    const allCompanies = await queryMany<{ id: string }>(
      database,
      `SELECT id FROM public.companies ORDER BY (slug = 'default') DESC, lower(name) ASC`,
    );
    return {
      isGlobalAdmin: true,
      manageableCompanyIds: allCompanies.map((c) => c.id),
    };
  }

  const managed = await queryMany<{ companyId: string }>(
    database,
    `
      SELECT cm.company_id AS "companyId"
      FROM public.company_members cm
      JOIN public.companies c ON c.id = cm.company_id
      WHERE cm.user_id = $1
        AND cm.role = 'company_admin'
        AND c.active = true
      ORDER BY (c.slug = 'default') DESC, lower(c.name) ASC
    `,
    [actorUserId],
  );

  return {
    isGlobalAdmin: false,
    manageableCompanyIds: managed.map((r) => r.companyId),
  };
}

export async function canUserManageUsers(
  actorUserId: string,
  database: DbExecutor = getDb(),
): Promise<boolean> {
  const scope = await resolveUserManagerScope(actorUserId, database);
  return scope.isGlobalAdmin || scope.manageableCompanyIds.length > 0;
}

export async function listManageableCompaniesWithDepartments(
  actorUserId: string,
  database: DbExecutor = getDb(),
): Promise<ManagedCompanyOption[]> {
  const scope = await resolveUserManagerScope(actorUserId, database);
  if (!scope.isGlobalAdmin && scope.manageableCompanyIds.length === 0) {
    return [];
  }

  const companies = scope.isGlobalAdmin
    ? await queryMany<{
        active: boolean;
        cnpj: string | null;
        id: string;
        name: string;
        slug: string;
      }>(
        database,
        `
          SELECT id, name, slug, cnpj, active
          FROM public.companies
          WHERE active = true
          ORDER BY (slug = 'default') DESC, lower(name) ASC
        `,
      )
    : await queryMany<{
        active: boolean;
        cnpj: string | null;
        id: string;
        name: string;
        slug: string;
      }>(
        database,
        `
          SELECT id, name, slug, cnpj, active
          FROM public.companies
          WHERE id = ANY($1::text[])
            AND active = true
          ORDER BY (slug = 'default') DESC, lower(name) ASC
        `,
        [scope.manageableCompanyIds],
      );

  if (companies.length === 0) {
    return [];
  }

  const companyIds = companies.map((c) => c.id);
  const departments = await queryMany<{
    active: boolean;
    companyId: string;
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
        COALESCE(active, true) AS active
      FROM public.workspaces
      WHERE company_id = ANY($1::text[])
        AND COALESCE(active, true) = true
      ORDER BY lower(name) ASC, created_at ASC
    `,
    [companyIds],
  );

  const byCompany = new Map<string, ManagedCompanyOption["departments"]>();
  for (const dept of departments) {
    const list = byCompany.get(dept.companyId) ?? [];
    list.push({
      active: dept.active,
      id: dept.id,
      name: dept.name,
      slug: dept.slug,
    });
    byCompany.set(dept.companyId, list);
  }

  return companies.map((company) => ({
    ...company,
    departments: byCompany.get(company.id) ?? [],
  }));
}

function deriveProfiles(input: {
  companyAdmins: UserCompanyAdminAssignment[];
  departmentAssignments: UserDepartmentAssignment[];
  isGlobalAdmin: boolean;
}): {
  displayProfile: UserDisplayProfileKey;
  profileType: UserAccessProfileType;
} {
  if (input.isGlobalAdmin) {
    return {
      displayProfile: "admin_global",
      profileType: "admin_global",
    };
  }
  if (input.companyAdmins.length > 0) {
    return {
      displayProfile: "company_admin",
      profileType: "company_admin",
    };
  }
  const hasManagerRole = input.departmentAssignments.some(
    (d) => d.role === "admin",
  );
  return {
    displayProfile: hasManagerRole ? "department_manager" : "operator",
    profileType: "department_access",
  };
}

async function hydrateUsers(
  userIds: string[],
  scope: ActorScope,
  database: DbExecutor,
): Promise<ManagedUserRecord[]> {
  if (userIds.length === 0) {
    return [];
  }

  const users = await queryMany<{
    active: boolean;
    createdAt: Date;
    email: string;
    id: string;
    name: string;
    role: string;
  }>(
    database,
    `
      SELECT
        id,
        name,
        email,
        role,
        COALESCE(active, true) AS active,
        "createdAt" AS "createdAt"
      FROM public."user"
      WHERE id = ANY($1::text[])
      ORDER BY (role = 'admin') DESC, lower(name) ASC, id ASC
    `,
    [userIds],
  );

  const companyAdminRows = await queryMany<{
    companyId: string;
    companyName: string;
    userId: string;
  }>(
    database,
    `
      SELECT
        cm.user_id AS "userId",
        cm.company_id AS "companyId",
        c.name AS "companyName"
      FROM public.company_members cm
      JOIN public.companies c ON c.id = cm.company_id
      WHERE cm.user_id = ANY($1::text[])
        AND cm.role = 'company_admin'
      ORDER BY lower(c.name) ASC
    `,
    [userIds],
  );

  const deptRows = await queryMany<{
    companyId: string;
    companyName: string;
    role: string;
    userId: string;
    workspaceId: string;
    workspaceName: string;
  }>(
    database,
    `
      SELECT
        wm.user_id AS "userId",
        wm.workspace_id AS "workspaceId",
        w.name AS "workspaceName",
        w.company_id AS "companyId",
        c.name AS "companyName",
        wm.role
      FROM public.workspace_members wm
      JOIN public.workspaces w ON w.id = wm.workspace_id
      JOIN public.companies c ON c.id = w.company_id
      WHERE wm.user_id = ANY($1::text[])
      ORDER BY lower(c.name) ASC, lower(w.name) ASC
    `,
    [userIds],
  );

  const allowedSet = scope.isGlobalAdmin
    ? null
    : new Set(scope.manageableCompanyIds);

  const companyAdminsByUser = new Map<string, UserCompanyAdminAssignment[]>();
  for (const row of companyAdminRows) {
    if (allowedSet && !allowedSet.has(row.companyId)) {
      continue;
    }
    const list = companyAdminsByUser.get(row.userId) ?? [];
    list.push({ companyId: row.companyId, companyName: row.companyName });
    companyAdminsByUser.set(row.userId, list);
  }

  const deptsByUser = new Map<string, UserDepartmentAssignment[]>();
  for (const row of deptRows) {
    if (allowedSet && !allowedSet.has(row.companyId)) {
      continue;
    }
    const list = deptsByUser.get(row.userId) ?? [];
    list.push({
      companyId: row.companyId,
      companyName: row.companyName,
      role: row.role === "admin" ? "admin" : "member",
      workspaceId: row.workspaceId,
      workspaceName: row.workspaceName,
    });
    deptsByUser.set(row.userId, list);
  }

  return users.map((u) => {
    const isGlobalAdmin = u.role === "admin";
    const companyAdmins = companyAdminsByUser.get(u.id) ?? [];
    const departmentAssignments = deptsByUser.get(u.id) ?? [];
    const { displayProfile, profileType } = deriveProfiles({
      companyAdmins,
      departmentAssignments,
      isGlobalAdmin,
    });

    return {
      active: u.active,
      companyAdmins,
      createdAt: u.createdAt.toISOString(),
      departmentAssignments,
      displayProfile,
      email: u.email,
      id: u.id,
      isGlobalAdmin,
      name: u.name,
      profileType,
    };
  });
}

export async function listManagedUsersForActor(
  actorUserId: string,
  filters: {
    companyId?: string;
    profile?: string;
    search?: string;
    status?: string;
  } = {},
  database: DbExecutor = getDb(),
): Promise<{
  activeGlobalAdminCount: number;
  currentUserId: string;
  isGlobalAdmin: boolean;
  manageableCompanies: ManagedCompanyOption[];
  users: ManagedUserRecord[];
}> {
  const scope = await resolveUserManagerScope(actorUserId, database);
  if (!scope.isGlobalAdmin && scope.manageableCompanyIds.length === 0) {
    throw new UserManagementError(
      "Você não tem permissão para gerenciar usuários.",
      403,
    );
  }

  const visibleIds = scope.isGlobalAdmin
    ? (
        await queryMany<{ id: string }>(
          database,
          `SELECT id FROM public."user" ORDER BY (role = 'admin') DESC, lower(name) ASC LIMIT 500`,
        )
      ).map((r) => r.id)
    : (
        await queryMany<{ id: string }>(
          database,
          `
            SELECT DISTINCT u.id
            FROM public."user" u
            LEFT JOIN public.company_members cm
              ON cm.user_id = u.id AND cm.company_id = ANY($1::text[])
            LEFT JOIN public.workspace_members wm ON wm.user_id = u.id
            LEFT JOIN public.workspaces w
              ON w.id = wm.workspace_id AND w.company_id = ANY($1::text[])
            WHERE u.role <> 'admin'
              AND (cm.user_id IS NOT NULL OR w.id IS NOT NULL)
            LIMIT 500
          `,
          [scope.manageableCompanyIds],
        )
      ).map((r) => r.id);

  const [allHydrated, manageableCompanies, globalAdminCountRow] =
    await Promise.all([
      hydrateUsers(visibleIds, scope, database),
      listManageableCompaniesWithDepartments(actorUserId, database),
      queryOne<{ count: number }>(
        database,
        `SELECT count(*)::int AS count FROM public."user" WHERE role = 'admin' AND COALESCE(active, true) = true`,
      ),
    ]);

  const search = (filters.search ?? "").trim().toLowerCase();
  const profile = (filters.profile ?? "").trim();
  const companyId = (filters.companyId ?? "").trim();
  const status = (filters.status ?? "").trim();

  const filtered = allHydrated.filter((u) => {
    if (search) {
      const hay = `${u.name} ${u.email}`.toLowerCase();
      if (!hay.includes(search)) {
        return false;
      }
    }
    if (status === "active" && !u.active) {
      return false;
    }
    if (status === "inactive" && u.active) {
      return false;
    }
    if (profile && profile !== "all" && u.displayProfile !== profile) {
      return false;
    }
    if (companyId && companyId !== "all") {
      if (u.isGlobalAdmin) {
        return true;
      }
      const inCompanyAdmin = u.companyAdmins.some(
        (c) => c.companyId === companyId,
      );
      const inDept = u.departmentAssignments.some(
        (d) => d.companyId === companyId,
      );
      if (!inCompanyAdmin && !inDept) {
        return false;
      }
    }
    return true;
  });

  return {
    activeGlobalAdminCount: globalAdminCountRow?.count ?? 0,
    currentUserId: actorUserId,
    isGlobalAdmin: scope.isGlobalAdmin,
    manageableCompanies,
    users: filtered,
  };
}

export async function getManagedUserForActor(
  actorUserId: string,
  targetUserId: string,
  database: DbExecutor = getDb(),
): Promise<{
  activeGlobalAdminCount: number;
  currentUserId: string;
  isGlobalAdmin: boolean;
  manageableCompanies: ManagedCompanyOption[];
  user: ManagedUserRecord;
}> {
  const scope = await resolveUserManagerScope(actorUserId, database);
  if (!scope.isGlobalAdmin && scope.manageableCompanyIds.length === 0) {
    throw new UserManagementError(
      "Você não tem permissão para visualizar este usuário.",
      403,
    );
  }

  const [hydrated, manageableCompanies, globalAdminCountRow] =
    await Promise.all([
      hydrateUsers([targetUserId], scope, database),
      listManageableCompaniesWithDepartments(actorUserId, database),
      queryOne<{ count: number }>(
        database,
        `SELECT count(*)::int AS count FROM public."user" WHERE role = 'admin' AND COALESCE(active, true) = true`,
      ),
    ]);

  const user = hydrated[0];
  if (!user) {
    throw new UserManagementError("Usuário não encontrado.", 404);
  }

  if (!scope.isGlobalAdmin) {
    if (user.isGlobalAdmin) {
      throw new UserManagementError(
        "Apenas um Administrador Geral pode visualizar ou editar esta conta.",
        403,
      );
    }
    const belongsToManaged =
      user.companyAdmins.length > 0 || user.departmentAssignments.length > 0;
    if (!belongsToManaged) {
      throw new UserManagementError(
        "Você não tem permissão para gerenciar usuários de outras empresas.",
        403,
      );
    }
  }

  return {
    activeGlobalAdminCount: globalAdminCountRow?.count ?? 0,
    currentUserId: actorUserId,
    isGlobalAdmin: scope.isGlobalAdmin,
    manageableCompanies,
    user,
  };
}

async function validateAndNormalizeAssignments(
  input: {
    companyIds: string[];
    departmentAssignments: Array<{ role: "admin" | "member"; workspaceId: string }>;
    profileType: UserAccessProfileType;
  },
  scope: ActorScope,
  database: DbExecutor,
): Promise<{
  companyIds: string[];
  departmentAssignments: Array<{ role: "admin" | "member"; workspaceId: string }>;
}> {
  if (input.profileType === "admin_global") {
    if (!scope.isGlobalAdmin) {
      throw new UserManagementError(
        "Apenas um Administrador Geral pode atribuir o perfil de Administrador Geral.",
        403,
      );
    }
    return { companyIds: [], departmentAssignments: [] };
  }

  const allowedCompanySet = new Set(scope.manageableCompanyIds);

  if (input.profileType === "company_admin") {
    const uniqueCompanyIds = Array.from(new Set(input.companyIds));
    if (uniqueCompanyIds.length === 0) {
      throw new UserManagementError(
        "Selecione pelo menos uma empresa para o Administrador de Empresa.",
        400,
      );
    }

    for (const cid of uniqueCompanyIds) {
      if (!scope.isGlobalAdmin && !allowedCompanySet.has(cid)) {
        throw new UserManagementError(
          "Você não tem permissão para atribuir acesso a esta empresa.",
          403,
        );
      }
    }

    const existing = await queryMany<{ id: string }>(
      database,
      `SELECT id FROM public.companies WHERE id = ANY($1::text[])`,
      [uniqueCompanyIds],
    );
    if (existing.length !== uniqueCompanyIds.length) {
      throw new UserManagementError(
        "Uma ou mais empresas selecionadas não foram encontradas.",
        400,
      );
    }

    return { companyIds: uniqueCompanyIds, departmentAssignments: [] };
  }

  // department_access
  const deduped = new Map<string, "admin" | "member">();
  for (const item of input.departmentAssignments) {
    deduped.set(item.workspaceId, item.role);
  }
  const workspaceIds = Array.from(deduped.keys());
  if (workspaceIds.length === 0) {
    throw new UserManagementError(
      "Selecione pelo menos um departamento para este usuário.",
      400,
    );
  }

  const workspaces = await queryMany<{ companyId: string; id: string }>(
    database,
    `SELECT id, company_id AS "companyId" FROM public.workspaces WHERE id = ANY($1::text[])`,
    [workspaceIds],
  );
  if (workspaces.length !== workspaceIds.length) {
    throw new UserManagementError(
      "Um ou mais departamentos selecionados não foram encontrados.",
      400,
    );
  }

  if (!scope.isGlobalAdmin) {
    for (const ws of workspaces) {
      if (!allowedCompanySet.has(ws.companyId)) {
        throw new UserManagementError(
          "Você não tem permissão para atribuir acesso a departamentos de outra empresa.",
          403,
        );
      }
    }
  }

  return {
    companyIds: [],
    departmentAssignments: workspaceIds.map((workspaceId) => ({
      role: deduped.get(workspaceId) ?? "member",
      workspaceId,
    })),
  };
}

async function hashUserPassword(plainPassword: string): Promise<string> {
  const ctx = await getAuth().$context;
  return ctx.password.hash(plainPassword);
}

export async function createManagedUser(
  actorUserId: string,
  rawInput: unknown,
  database: DbPool = getDb(),
): Promise<ManagedUserRecord> {
  const parsed = createManagedUserSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new UserManagementError(
      parsed.error.issues[0]?.message ?? "Dados inválidos para criar o usuário.",
      400,
    );
  }

  const scope = await resolveUserManagerScope(actorUserId, database);
  if (!scope.isGlobalAdmin && scope.manageableCompanyIds.length === 0) {
    throw new UserManagementError(
      "Você não tem permissão para cadastrar usuários.",
      403,
    );
  }

  const input = parsed.data;
  const normalized = await validateAndNormalizeAssignments(
    {
      companyIds: input.companyIds,
      departmentAssignments: input.departmentAssignments,
      profileType: input.profileType,
    },
    scope,
    database,
  );

  const passwordHash = await hashUserPassword(input.password);
  const newUserId = randomUUID();
  const accountId = randomUUID();

  await withTransaction(async (tx) => {
    const duplicate = await queryOne<{ id: string }>(
      tx,
      `SELECT id FROM public."user" WHERE lower(email) = lower($1) LIMIT 1`,
      [input.email],
    );
    if (duplicate) {
      throw new UserManagementError(
        "Já existe um usuário cadastrado com este e-mail.",
        409,
      );
    }

    const dbRole = input.profileType === "admin_global" ? "admin" : "user";
    await tx.query(
      `
        INSERT INTO public."user" (id, name, email, "emailVerified", role, active)
        VALUES ($1, $2, $3, true, $4, true)
      `,
      [newUserId, input.name, input.email, dbRole],
    );

    await tx.query(
      `
        INSERT INTO public.account (id, "accountId", "providerId", "userId", password)
        VALUES ($1, $2, 'credential', $2, $3)
      `,
      [accountId, newUserId, passwordHash],
    );

    if (input.profileType === "company_admin") {
      for (const companyId of normalized.companyIds) {
        await tx.query(
          `
            INSERT INTO public.company_members (company_id, user_id, role)
            VALUES ($1, $2, 'company_admin')
            ON CONFLICT (company_id, user_id) DO UPDATE SET role = 'company_admin'
          `,
          [companyId, newUserId],
        );
      }
    } else if (input.profileType === "department_access") {
      for (const assignment of normalized.departmentAssignments) {
        await tx.query(
          `
            INSERT INTO public.workspace_members (workspace_id, user_id, role)
            VALUES ($1, $2, $3)
            ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role
          `,
          [assignment.workspaceId, newUserId, assignment.role],
        );
      }
    }
  }, database);

  const hydrated = await hydrateUsers([newUserId], scope, database);
  if (!hydrated[0]) {
    throw new UserManagementError(
      "Não foi possível carregar o usuário recém-criado.",
      500,
    );
  }
  return hydrated[0];
}

export async function updateManagedUser(
  actorUserId: string,
  targetUserId: string,
  rawInput: unknown,
  database: DbPool = getDb(),
): Promise<ManagedUserRecord> {
  const parsed = updateManagedUserSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new UserManagementError(
      parsed.error.issues[0]?.message ?? "Dados inválidos para atualizar o usuário.",
      400,
    );
  }

  const scope = await resolveUserManagerScope(actorUserId, database);
  if (!scope.isGlobalAdmin && scope.manageableCompanyIds.length === 0) {
    throw new UserManagementError(
      "Você não tem permissão para editar usuários.",
      403,
    );
  }

  const input = parsed.data;

  // Verify access & load target
  const existingCtx = await getManagedUserForActor(
    actorUserId,
    targetUserId,
    database,
  );
  const target = existingCtx.user;

  const nextActive = input.active ?? target.active;
  const nextProfileType = input.profileType ?? target.profileType;

  // Anti-self-lockout #1: cannot deactivate own account
  if (targetUserId === actorUserId && !nextActive) {
    throw new UserManagementError(
      "Você não pode desativar a sua própria conta.",
      400,
    );
  }

  // Anti-self-lockout #2: cannot remove own Administrador Geral role
  if (
    targetUserId === actorUserId &&
    target.isGlobalAdmin &&
    nextProfileType !== "admin_global"
  ) {
    throw new UserManagementError(
      "Você não pode remover o seu próprio perfil de Administrador Geral.",
      400,
    );
  }

  const normalized =
    input.profileType !== undefined ||
    input.companyIds !== undefined ||
    input.departmentAssignments !== undefined
      ? await validateAndNormalizeAssignments(
          {
            companyIds:
              input.companyIds ??
              target.companyAdmins.map((c) => c.companyId),
            departmentAssignments:
              input.departmentAssignments ??
              target.departmentAssignments.map((d) => ({
                role: d.role,
                workspaceId: d.workspaceId,
              })),
            profileType: nextProfileType,
          },
          scope,
          database,
        )
      : null;

  await withTransaction(async (tx) => {
    // Serialize global admin transitions to guarantee at least one active global admin
    await tx.query(`SELECT pg_advisory_xact_lock($1)`, [ROLE_CHANGE_LOCK_ID]);

    const currentRow = await queryOne<{
      active: boolean;
      email: string;
      id: string;
      role: string;
    }>(
      tx,
      `SELECT id, email, role, COALESCE(active, true) AS active FROM public."user" WHERE id = $1`,
      [targetUserId],
    );

    if (!currentRow) {
      throw new UserManagementError("Usuário não encontrado.", 404);
    }

    const wasActiveGlobalAdmin =
      currentRow.role === "admin" && currentRow.active !== false;
    const willBeActiveGlobalAdmin =
      nextProfileType === "admin_global" && nextActive;

    // Anti-lockout #3: cannot deactivate or demote the last active Administrador Geral
    if (wasActiveGlobalAdmin && !willBeActiveGlobalAdmin) {
      const otherAdmins = await queryOne<{ count: number }>(
        tx,
        `
          SELECT count(*)::int AS count
          FROM public."user"
          WHERE role = 'admin'
            AND COALESCE(active, true) = true
            AND id <> $1
        `,
        [targetUserId],
      );
      if ((otherAdmins?.count ?? 0) === 0) {
        throw new UserManagementError(
          "Não é possível desativar ou rebaixar o último Administrador Geral ativo do sistema.",
          400,
        );
      }
    }

    if (input.email && input.email.toLowerCase() !== currentRow.email.toLowerCase()) {
      const duplicate = await queryOne<{ id: string }>(
        tx,
        `SELECT id FROM public."user" WHERE lower(email) = lower($1) AND id <> $2 LIMIT 1`,
        [input.email, targetUserId],
      );
      if (duplicate) {
        throw new UserManagementError(
          "Já existe outro usuário cadastrado com este e-mail.",
          409,
        );
      }
    }

    const nextDbRole =
      nextProfileType === "admin_global" ? "admin" : "user";

    await tx.query(
      `
        UPDATE public."user"
        SET
          name = COALESCE($2, name),
          email = COALESCE($3, email),
          role = $4,
          active = $5,
          "updatedAt" = current_timestamp
        WHERE id = $1
      `,
      [
        targetUserId,
        input.name ?? null,
        input.email ?? null,
        nextDbRole,
        nextActive,
      ],
    );

    // If deactivated, immediately revoke active sessions
    if (!nextActive) {
      await tx.query(`DELETE FROM public.session WHERE "userId" = $1`, [
        targetUserId,
      ]);
    }

    if (normalized) {
      if (scope.isGlobalAdmin) {
        await tx.query(`DELETE FROM public.company_members WHERE user_id = $1`, [
          targetUserId,
        ]);
        await tx.query(
          `DELETE FROM public.workspace_members WHERE user_id = $1`,
          [targetUserId],
        );
      } else {
        // Only modify assignments inside the companies managed by this company_admin
        await tx.query(
          `
            DELETE FROM public.company_members
            WHERE user_id = $1 AND company_id = ANY($2::text[])
          `,
          [targetUserId, scope.manageableCompanyIds],
        );
        await tx.query(
          `
            DELETE FROM public.workspace_members wm
            USING public.workspaces w
            WHERE wm.workspace_id = w.id
              AND wm.user_id = $1
              AND w.company_id = ANY($2::text[])
          `,
          [targetUserId, scope.manageableCompanyIds],
        );
      }

      if (nextProfileType === "company_admin") {
        for (const companyId of normalized.companyIds) {
          await tx.query(
            `
              INSERT INTO public.company_members (company_id, user_id, role)
              VALUES ($1, $2, 'company_admin')
              ON CONFLICT (company_id, user_id) DO UPDATE SET role = 'company_admin'
            `,
            [companyId, targetUserId],
          );
        }
      } else if (nextProfileType === "department_access") {
        for (const assignment of normalized.departmentAssignments) {
          await tx.query(
            `
              INSERT INTO public.workspace_members (workspace_id, user_id, role)
              VALUES ($1, $2, $3)
              ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role
            `,
            [assignment.workspaceId, targetUserId, assignment.role],
          );
        }
      }
    }
  }, database);

  const updated = await hydrateUsers([targetUserId], scope, database);
  if (!updated[0]) {
    throw new UserManagementError("Usuário não encontrado.", 404);
  }
  return updated[0];
}

export async function resetManagedUserPassword(
  actorUserId: string,
  targetUserId: string,
  rawInput: unknown,
  database: DbPool = getDb(),
): Promise<void> {
  const parsed = resetManagedUserPasswordSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new UserManagementError(
      parsed.error.issues[0]?.message ?? "Informe uma senha válida.",
      400,
    );
  }

  // Enforces actor scope and existence
  await getManagedUserForActor(actorUserId, targetUserId, database);

  const passwordHash = await hashUserPassword(parsed.data.password);

  await withTransaction(async (tx) => {
    const existingAccount = await queryOne<{ id: string }>(
      tx,
      `
        SELECT id FROM public.account
        WHERE "userId" = $1 AND "providerId" = 'credential'
        LIMIT 1
      `,
      [targetUserId],
    );

    if (existingAccount) {
      await tx.query(
        `
          UPDATE public.account
          SET password = $2, "updatedAt" = current_timestamp
          WHERE id = $1
        `,
        [existingAccount.id, passwordHash],
      );
    } else {
      await tx.query(
        `
          INSERT INTO public.account (id, "accountId", "providerId", "userId", password)
          VALUES ($1, $2, 'credential', $2, $3)
        `,
        [randomUUID(), targetUserId, passwordHash],
      );
    }

    // Revoke other sessions of the target user (keep current session if resetting own password)
    if (targetUserId !== actorUserId) {
      await tx.query(`DELETE FROM public.session WHERE "userId" = $1`, [
        targetUserId,
      ]);
    }
  }, database);
}
