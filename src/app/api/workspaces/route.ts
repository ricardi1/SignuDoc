import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import {
  createWorkspace,
  listManageableWorkspacesForUser,
  WorkspaceError,
} from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

export async function GET(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  try {
    const data = await listManageableWorkspacesForUser(
      sessionResult.user.id,
      getDb(),
    );

    if (!data.isGlobalAdmin && data.workspaces.length === 0) {
      return NextResponse.json(
        { error: "Você não tem permissão para gerenciar departamentos." },
        { headers: NO_STORE, status: 403 },
      );
    }

    return NextResponse.json(data, { headers: NO_STORE, status: 200 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message, ...(error.details ?? {}) },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível carregar os departamentos." },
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
    const workspace = await createWorkspace(
      sessionResult.user.id,
      body,
      getDb(),
    );

    return NextResponse.json({ workspace }, { headers: NO_STORE, status: 201 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message, ...(error.details ?? {}) },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível criar o departamento." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
