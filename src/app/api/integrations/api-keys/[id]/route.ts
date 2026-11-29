import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import { resolveActiveWorkspaceFromRequest } from "@/lib/workspace-context";
import {
  deleteWorkspaceApiKey,
  revokeWorkspaceApiKey,
} from "@/lib/workspace-api-keys";
import { WorkspaceError } from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

type KeyRouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: Request, context: KeyRouteContext) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;

  try {
    const database = getDb();
    const { activeWorkspace } = await resolveActiveWorkspaceFromRequest(
      sessionResult.user.id,
      request,
      database,
    );
    await revokeWorkspaceApiKey(
      sessionResult.user.id,
      activeWorkspace.id,
      id,
      database,
    );

    return NextResponse.json({ ok: true }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível revogar a chave de API." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function DELETE(request: Request, context: KeyRouteContext) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;

  try {
    const database = getDb();
    const { activeWorkspace } = await resolveActiveWorkspaceFromRequest(
      sessionResult.user.id,
      request,
      database,
    );
    await deleteWorkspaceApiKey(
      sessionResult.user.id,
      activeWorkspace.id,
      id,
      database,
    );

    return NextResponse.json({ ok: true }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível excluir a chave de API." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
