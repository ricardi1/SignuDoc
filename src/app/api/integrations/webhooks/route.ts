import { NextResponse } from "next/server";

import { recordAdminAuditLog } from "@/lib/admin-audit";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import { getClientIpAddress } from "@/lib/security/request";
import {
  createWorkspaceWebhook,
  listWorkspaceWebhooks,
} from "@/lib/webhooks";
import { resolveActiveWorkspaceFromRequest } from "@/lib/workspace-context";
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
    const webhooks = await listWorkspaceWebhooks(
      sessionResult.user.id,
      activeWorkspace.id,
      database,
    );

    return NextResponse.json(
      { webhooks, workspace: activeWorkspace },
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
      { error: "Não foi possível carregar os webhooks." },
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
    const webhook = await createWorkspaceWebhook(
      sessionResult.user.id,
      activeWorkspace.id,
      body,
      database,
    );

    await recordAdminAuditLog(
      {
        action: "webhook.created",
        actorUserId: sessionResult.user.id,
        category: "companies",
        companyId: activeWorkspace.companyId ?? null,
        ipAddress: getClientIpAddress(request.headers),
        metadata: { events: webhook.events },
        resourceId: webhook.id,
        resourceLabel: webhook.name,
        resourceType: "webhook",
        workspaceId: activeWorkspace.id,
      },
      database,
    );

    return NextResponse.json({ webhook }, { headers: NO_STORE, status: 201 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível cadastrar o webhook." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
