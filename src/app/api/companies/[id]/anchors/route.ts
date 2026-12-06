import { NextResponse } from "next/server";

import {
  createAnchorRuleSchema,
  listEffectiveAnchorRulesForCompany,
  upsertCompanyAnchorRule,
} from "@/lib/anchor-rules";
import { isAdminUser } from "@/lib/auth/admin";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { isCompanyAdmin } from "@/lib/companies";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";

const NO_STORE = { "cache-control": "private, no-store" };

type Context = { params: Promise<{ id: string }> };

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

export async function GET(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;

  try {
    const auth = await authorizeCompanyAnchors(sessionResult.user.id, id);
    if (!auth.allowed) {
      return NextResponse.json(
        { error: "Sem permissão para gerenciar âncoras neste escopo." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const rules = await listEffectiveAnchorRulesForCompany(auth.companyId);
    return NextResponse.json(
      { companyId: auth.companyId, rules },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    logRouteError(error, {
      category: "anchor_rules",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to list company anchor rules.",
      metadata: { scopeId: id },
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

  const { id } = await context.params;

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
      { error: parsed.error.issues[0]?.message ?? "Dados da regra inválidos." },
      { headers: NO_STORE, status: 400 },
    );
  }

  try {
    const auth = await authorizeCompanyAnchors(sessionResult.user.id, id);
    if (!auth.allowed) {
      return NextResponse.json(
        { error: "Sem permissão para criar regras de âncoras neste escopo." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const rule = await upsertCompanyAnchorRule(auth.companyId, parsed.data);
    return NextResponse.json({ rule }, { headers: NO_STORE, status: 201 });
  } catch (error) {
    logRouteError(error, {
      category: "anchor_rules",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to create company anchor rule.",
      metadata: { prefix: parsed.data.prefix, scopeId: id },
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível salvar a regra de âncora." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
