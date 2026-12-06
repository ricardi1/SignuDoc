import { NextResponse } from "next/server";

import {
  deleteWorkspaceAnchorRule,
  updateAnchorRuleSchema,
  updateWorkspaceAnchorRule,
} from "@/lib/anchor-rules";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import { getUserWorkspacePermissions } from "@/lib/workspace-rbac";
import { canUserManageWorkspace } from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

type Context = { params: Promise<{ id: string; ruleId: string }> };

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

export async function PATCH(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id: workspaceId, ruleId } = await context.params;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo JSON inválido." },
      { headers: NO_STORE, status: 400 },
    );
  }

  const parsed = updateAnchorRuleSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados da regra inválidos." },
      { headers: NO_STORE, status: 400 },
    );
  }

  try {
    if (!(await canAccessWorkspaceAnchors(sessionResult.user.id, workspaceId))) {
      return NextResponse.json(
        { error: "Sem permissão para editar regras de âncoras deste workspace." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const rule = await updateWorkspaceAnchorRule(workspaceId, ruleId, parsed.data);
    if (!rule) {
      return NextResponse.json(
        { error: "Regra de âncora não encontrada." },
        { headers: NO_STORE, status: 404 },
      );
    }

    return NextResponse.json({ rule }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    logRouteError(error, {
      category: "anchor_rules",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to update workspace anchor rule.",
      metadata: { ruleId, workspaceId },
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível atualizar a regra de âncora." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function DELETE(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id: workspaceId, ruleId } = await context.params;

  try {
    if (!(await canAccessWorkspaceAnchors(sessionResult.user.id, workspaceId))) {
      return NextResponse.json(
        { error: "Sem permissão para remover regras de âncoras deste workspace." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const deleted = await deleteWorkspaceAnchorRule(workspaceId, ruleId);
    if (!deleted) {
      return NextResponse.json(
        { error: "Regra customizada não encontrada neste workspace (regras globais não podem ser excluídas)." },
        { headers: NO_STORE, status: 404 },
      );
    }

    return NextResponse.json({ deleted: true, id: ruleId }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    logRouteError(error, {
      category: "anchor_rules",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to delete workspace anchor rule.",
      metadata: { ruleId, workspaceId },
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível remover a regra de âncora." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
