import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import {
  deleteWorkspace,
  updateWorkspace,
  WorkspaceError,
} from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

type WorkspaceRouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: Request, context: WorkspaceRouteContext) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as unknown;

  try {
    const workspace = await updateWorkspace(
      sessionResult.user.id,
      id,
      body,
      getDb(),
    );

    return NextResponse.json({ workspace }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message, ...(error.details ?? {}) },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível atualizar o departamento." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function DELETE(
  request: Request,
  context: WorkspaceRouteContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;
  const url = new URL(request.url);
  const confirm = url.searchParams.get("confirm") === "true";

  try {
    const result = await deleteWorkspace(
      sessionResult.user.id,
      id,
      { confirm },
      getDb(),
    );

    return NextResponse.json(
      { ok: true, ...result },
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
      { error: "Não foi possível excluir o departamento." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
