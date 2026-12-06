import { NextResponse } from "next/server";

import {
  createAnchorRuleSchema,
  listEffectiveAnchorRulesForWorkspace,
  upsertWorkspaceAnchorRule,
} from "@/lib/anchor-rules";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import { getUserWorkspacePermissions } from "@/lib/workspace-rbac";
import { canUserManageWorkspace } from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

type Context = { params: Promise<{ id: string }> };

async function canAccessWorkspaceAnchors(
  userId: string,
  workspaceId: string,
): Promise<boolean> {
  const database = getDb();
  if (await canUserManageWorkspace(userId, workspaceId, database)) {
    return true;
  }
  const perms = await getUserWorkspacePermissions(userId, workspaceId, database);
  return perms.has("workspace.settings") || perms.has("workspace.developers");
}

export async function GET(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id: workspaceId } = await context.params;

  try {
    if (!(await canAccessWorkspaceAnchors(sessionResult.user.id, workspaceId))) {
      return NextResponse.json(
        { error: "Sem permissão para visualizar o motor de âncoras deste workspace." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const rules = await listEffectiveAnchorRulesForWorkspace(workspaceId);
    return NextResponse.json({ rules }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    logRouteError(error, {
      category: "anchor_rules",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to list workspace anchor rules.",
      metadata: { workspaceId },
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível carregar as regras de âncoras." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function POST(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id: workspaceId } = await context.params;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo JSON inválido." },
      { headers: NO_STORE, status: 400 },
    );
  }

  const parsed = createAnchorRuleSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados da regra de âncora inválidos." },
      { headers: NO_STORE, status: 400 },
    );
  }

  try {
    if (!(await canAccessWorkspaceAnchors(sessionResult.user.id, workspaceId))) {
      return NextResponse.json(
        { error: "Sem permissão para gerenciar o motor de âncoras deste workspace." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const rule = await upsertWorkspaceAnchorRule(workspaceId, parsed.data);
    return NextResponse.json({ rule }, { headers: NO_STORE, status: 201 });
  } catch (error) {
    logRouteError(error, {
      category: "anchor_rules",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to save workspace anchor rule.",
      metadata: { prefix: parsed.data.prefix, workspaceId },
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível salvar a regra de âncora." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
