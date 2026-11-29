import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import { sendTestWorkspaceWebhook } from "@/lib/webhooks";
import { resolveActiveWorkspaceFromRequest } from "@/lib/workspace-context";
import { WorkspaceError } from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

type WebhookTestRouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(
  request: Request,
  context: WebhookTestRouteContext,
) {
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
    const delivery = await sendTestWorkspaceWebhook(
      sessionResult.user.id,
      activeWorkspace.id,
      id,
      database,
    );

    return NextResponse.json({ delivery }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível enviar o teste do webhook." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
