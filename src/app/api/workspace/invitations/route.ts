import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import { resolveActiveWorkspaceFromRequest } from "@/lib/workspace-context";
import {
  createWorkspaceInvitation,
  listWorkspaceInvitations,
} from "@/lib/workspace-invitations";
import { WorkspaceError } from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

export async function GET(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  try {
    const database = getDb();
    const { activeWorkspace } = await resolveActiveWorkspaceFromRequest(
      sessionResult.user.id,
      request,
      database,
    );
    const invitations = await listWorkspaceInvitations(
      sessionResult.user.id,
      activeWorkspace.id,
      database,
    );

    return NextResponse.json(
      { invitations, workspaceId: activeWorkspace.id },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível carregar os convites." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const body = (await request.json().catch(() => null)) as unknown;

  try {
    const database = getDb();
    const { activeWorkspace } = await resolveActiveWorkspaceFromRequest(
      sessionResult.user.id,
      request,
      database,
    );
    const result = await createWorkspaceInvitation(
      sessionResult.user.id,
      activeWorkspace.id,
      body,
      database,
    );

    return NextResponse.json(result, { headers: NO_STORE, status: 201 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível criar o convite." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
