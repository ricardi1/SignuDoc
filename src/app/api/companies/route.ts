import { NextResponse } from "next/server";

import { recordAdminAuditLog } from "@/lib/admin-audit";
import { isAdminUser } from "@/lib/auth/admin";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import {
  CompanyMutationError,
  createCompany,
  createCompanySchema,
  listCompaniesWithStatsForUser,
} from "@/lib/companies";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";

const NO_STORE = { "cache-control": "private, no-store" };

export async function GET(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  try {
    const companies = await listCompaniesWithStatsForUser(sessionResult.user.id);
    return NextResponse.json({ companies }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    logRouteError(error, {
      category: "companies",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to list companies for user.",
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível carregar as empresas." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo JSON inválido." },
      { headers: NO_STORE, status: 400 },
    );
  }

  const parsed = createCompanySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados da empresa inválidos." },
      { headers: NO_STORE, status: 400 },
    );
  }

  try {
    if (!(await isAdminUser(sessionResult.user.id))) {
      return NextResponse.json(
        { error: "Apenas administradores globais podem cadastrar empresas." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const company = await createCompany(parsed.data);
    await recordAdminAuditLog({
      action: "company.created",
      actorUserId: sessionResult.user.id,
      category: "companies",
      companyId: company.id,
      ipAddress: getClientIpAddress(request.headers),
      resourceId: company.id,
      resourceLabel: company.name,
      resourceType: "company",
    });
    return NextResponse.json({ company }, { headers: NO_STORE, status: 201 });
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
        { error: "Já existe uma empresa cadastrada com esse nome." },
        { headers: NO_STORE, status: 409 },
      );
    }

    logRouteError(error, {
      category: "companies",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to create company.",
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível criar a empresa." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
