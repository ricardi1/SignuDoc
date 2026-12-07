import { NextResponse } from "next/server";

import { recordAdminAuditLog } from "@/lib/admin-audit";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import {
  CompanyMutationError,
  getCompanyById,
  isCompanyAdmin,
  updateCompany,
  updateCompanySchema,
} from "@/lib/companies";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";

const NO_STORE = { "cache-control": "private, no-store" };

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;

  try {
    if (!(await isCompanyAdmin(sessionResult.user.id, id))) {
      return NextResponse.json(
        { error: "Sem permissão para acessar esta empresa." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const company = await getCompanyById(id);
    if (!company) {
      return NextResponse.json(
        { error: "Empresa não encontrada." },
        { headers: NO_STORE, status: 404 },
      );
    }

    return NextResponse.json({ company }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    logRouteError(error, {
      category: "companies",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to load company details.",
      metadata: { companyId: id },
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível carregar a empresa." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function PATCH(request: Request, context: Context) {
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

  const parsed = updateCompanySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
      { headers: NO_STORE, status: 400 },
    );
  }

  try {
    if (!(await isCompanyAdmin(sessionResult.user.id, id))) {
      return NextResponse.json(
        { error: "Sem permissão para editar esta empresa." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const company = await updateCompany(id, parsed.data);
    if (!company) {
      return NextResponse.json(
        { error: "Empresa não encontrada." },
        { headers: NO_STORE, status: 404 },
      );
    }

    void recordAdminAuditLog({
      action: company.active ? "company.updated" : "company.deactivated",
      actorUserId: sessionResult.user.id,
      category: "companies",
      companyId: company.id,
      ipAddress: getClientIpAddress(request.headers),
      metadata: { active: company.active },
      resourceId: company.id,
      resourceLabel: company.name,
      resourceType: "company",
    }).catch(() => {});

    return NextResponse.json({ company }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    if (error instanceof CompanyMutationError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    const pgCode = (error as { code?: string })?.code;
    if (pgCode === "23505") {
      return NextResponse.json(
        { error: "Já existe outra empresa cadastrada com esses dados." },
        { headers: NO_STORE, status: 409 },
      );
    }
    if (pgCode === "22001") {
      return NextResponse.json(
        { error: "Um dos campos preenchidos excedeu o tamanho máximo permitido." },
        { headers: NO_STORE, status: 400 },
      );
    }

    logRouteError(error, {
      category: "companies",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to update company.",
      metadata: { companyId: id },
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível atualizar a empresa." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function PUT(request: Request, context: Context) {
  return PATCH(request, context);
}
