import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import {
  getWorkspaceSettingsView,
  updateWorkspaceSettings,
} from "@/lib/workspace-settings";
import { WorkspaceError } from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;

  try {
    const settings = await getWorkspaceSettingsView(sessionResult.user.id, id);
    return NextResponse.json({ settings }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível carregar as configurações do departamento." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function PUT(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo JSON inválido." },
      { headers: NO_STORE, status: 400 },
    );
  }

  try {
    const settings = await updateWorkspaceSettings(
      sessionResult.user.id,
      id,
      body,
    );
    return NextResponse.json({ settings }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível salvar as configurações do departamento." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
