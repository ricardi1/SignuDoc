import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import {
  deleteWorkspaceWebhook,
  updateWorkspaceWebhook,
} from "@/lib/webhooks";
import { resolveActiveWorkspaceFromRequest } from "@/lib/workspace-context";
import { WorkspaceError } from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

type WebhookRouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: Request, context: WebhookRouteContext) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as unknown;

  try {
    const database = getDb();
    const { activeWorkspace } = await resolveActiveWorkspaceFromRequest(
      sessionResult.user.id,
      request,
      database,
    );
    const webhook = await updateWorkspaceWebhook(
      sessionResult.user.id,
      activeWorkspace.id,
      id,
      body,
      database,
    );

    return NextResponse.json({ webhook }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível atualizar o webhook." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function DELETE(request: Request, context: WebhookRouteContext) {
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
    await deleteWorkspaceWebhook(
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
      { error: "Não foi possível excluir o webhook." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
