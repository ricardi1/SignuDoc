import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import {
  removeWorkspaceMember,
  updateWorkspaceMemberRole,
  WorkspaceError,
} from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

type WorkspaceMemberRouteContext = {
  params: Promise<{ id: string; userId: string }>;
};

export async function PATCH(
  request: Request,
  context: WorkspaceMemberRouteContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id, userId } = await context.params;
  const body = (await request.json().catch(() => null)) as unknown;

  try {
    await updateWorkspaceMemberRole(
      sessionResult.user.id,
      id,
      userId,
      body,
      getDb(),
    );

    return NextResponse.json({ ok: true }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message, ...(error.details ?? {}) },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível atualizar o papel do membro." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function DELETE(
  request: Request,
  context: WorkspaceMemberRouteContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id, userId } = await context.params;

  try {
    await removeWorkspaceMember(sessionResult.user.id, id, userId, getDb());
    return NextResponse.json({ ok: true }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message, ...(error.details ?? {}) },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível remover o membro do departamento." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
