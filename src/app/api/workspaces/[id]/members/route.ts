import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb, queryMany } from "@/lib/db/connection";
import { buildUserAvatarPath } from "@/lib/user-avatar";
import {
  assignWorkspaceMemberRole,
  ensureDefaultWorkspaceRoles,
} from "@/lib/workspace-rbac";
import {
  addWorkspaceMember,
  listWorkspaceMembers,
  WorkspaceError,
} from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

type WorkspaceMembersRouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(
  request: Request,
  context: WorkspaceMembersRouteContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;

  try {
    const database = getDb();
    await ensureDefaultWorkspaceRoles(id, database);
    const data = await listWorkspaceMembers(
      sessionResult.user.id,
      id,
      database,
    );

    const extraRows = await queryMany<{
      avatarKey: string | null;
      avatarUpdatedAt: string | Date | null;
      roleId: string | null;
      roleName: string | null;
      roleSlug: string | null;
      userId: string;
    }>(
      database,
      `
        SELECT
          wm.user_id AS "userId",
          wm.role_id AS "roleId",
          wr.name AS "roleName",
          wr.slug AS "roleSlug",
          u.avatar_key AS "avatarKey",
          u.avatar_updated_at AS "avatarUpdatedAt"
        FROM public.workspace_members wm
        LEFT JOIN public.workspace_roles wr ON wr.id = wm.role_id
        JOIN public."user" u ON u.id = wm.user_id
        WHERE wm.workspace_id = $1
      `,
      [id],
    ).catch(() => []);

    const extraByUserId = new Map(extraRows.map((row) => [row.userId, row]));
    const enrichedMembers = data.members.map((member) => {
      const extra = extraByUserId.get(member.userId);
      return {
        ...member,
        avatarUrl: extra?.avatarKey
          ? buildUserAvatarPath(
              member.userId,
              extra.avatarUpdatedAt ?? extra.avatarKey,
            )
          : null,
        roleId: extra?.roleId ?? null,
        roleName:
          extra?.roleName ??
          (member.role === "admin" ? "Admin da Empresa" : "Operador"),
        roleSlug:
          extra?.roleSlug ?? (member.role === "admin" ? "admin" : "operator"),
      };
    });

    return NextResponse.json(
      { ...data, members: enrichedMembers },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message, ...(error.details ?? {}) },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível carregar os membros do departamento." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function POST(
  request: Request,
  context: WorkspaceMembersRouteContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as unknown;

  try {
    const database = getDb();
    const member = await addWorkspaceMember(
      sessionResult.user.id,
      id,
      body,
      database,
    );

    const requestedRoleId =
      typeof body === "object" &&
      body !== null &&
      typeof (body as { roleId?: unknown }).roleId === "string"
        ? (body as { roleId: string }).roleId
        : null;

    if (requestedRoleId) {
      await assignWorkspaceMemberRole(
        sessionResult.user.id,
        id,
        member.userId,
        requestedRoleId,
        database,
      ).catch(() => undefined);
    }

    return NextResponse.json({ member }, { headers: NO_STORE, status: 201 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message, ...(error.details ?? {}) },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível adicionar o membro ao departamento." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
