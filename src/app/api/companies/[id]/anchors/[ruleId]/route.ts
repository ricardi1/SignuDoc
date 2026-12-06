import { NextResponse } from "next/server";

import {
  deleteCompanyAnchorRule,
  updateAnchorRuleSchema,
  updateCompanyAnchorRule,
} from "@/lib/anchor-rules";
import { isAdminUser } from "@/lib/auth/admin";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { isCompanyAdmin } from "@/lib/companies";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";

const NO_STORE = { "cache-control": "private, no-store" };

type Context = { params: Promise<{ id: string; ruleId: string }> };

async function authorizeCompanyAnchors(
  userId: string,
  scopeId: string,
): Promise<{ allowed: boolean; companyId: string | null }> {
  if (scopeId === "global") {
    return { allowed: await isAdminUser(userId), companyId: null };
  }
  return {
    allowed: await isCompanyAdmin(userId, scopeId),
    companyId: scopeId,
  };
}

export async function PATCH(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id, ruleId } = await context.params;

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
    const auth = await authorizeCompanyAnchors(sessionResult.user.id, id);
    if (!auth.allowed) {
      return NextResponse.json(
        { error: "Sem permissão para editar regras de âncoras neste escopo." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const rule = await updateCompanyAnchorRule(
      auth.companyId,
      ruleId,
      parsed.data,
    );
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
      message: "Failed to update company anchor rule.",
      metadata: { ruleId, scopeId: id },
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

  const { id, ruleId } = await context.params;

  try {
    const auth = await authorizeCompanyAnchors(sessionResult.user.id, id);
    if (!auth.allowed) {
      return NextResponse.json(
        { error: "Sem permissão para remover regras de âncoras neste escopo." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const deleted = await deleteCompanyAnchorRule(auth.companyId, ruleId);
    if (!deleted) {
      return NextResponse.json(
        { error: "Regra não encontrada neste escopo." },
        { headers: NO_STORE, status: 404 },
      );
    }

    return NextResponse.json(
      { deleted: true, id: ruleId },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    logRouteError(error, {
      category: "anchor_rules",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to delete company anchor rule.",
      metadata: { ruleId, scopeId: id },
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível remover a regra de âncora." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
