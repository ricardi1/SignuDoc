import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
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
    const data = await listWorkspaceMembers(sessionResult.user.id, id, getDb());
    return NextResponse.json(data, { headers: NO_STORE, status: 200 });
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
    const member = await addWorkspaceMember(
      sessionResult.user.id,
      id,
      body,
      getDb(),
    );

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
