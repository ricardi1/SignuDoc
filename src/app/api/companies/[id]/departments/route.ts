import { NextResponse } from "next/server";

import { recordAdminAuditLog } from "@/lib/admin-audit";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import {
  CompanyMutationError,
  createCompanyDepartment,
  createDepartmentSchema,
  isCompanyAdmin,
  listCompanyDepartments,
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

  const { id: companyId } = await context.params;

  try {
    if (!(await isCompanyAdmin(sessionResult.user.id, companyId))) {
      return NextResponse.json(
        { error: "Você não tem permissão para visualizar os departamentos desta empresa." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const departments = await listCompanyDepartments(companyId);
    return NextResponse.json({ departments }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    logRouteError(error, {
      category: "departments",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to list company departments.",
      metadata: { companyId },
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível carregar os departamentos." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function POST(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id: companyId } = await context.params;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Não foi possível ler os dados enviados." },
      { headers: NO_STORE, status: 400 },
    );
  }

  const parsed = createDepartmentSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Informe um nome válido para o departamento." },
      { headers: NO_STORE, status: 400 },
    );
  }

  try {
    if (!(await isCompanyAdmin(sessionResult.user.id, companyId))) {
      return NextResponse.json(
        { error: "Você não tem permissão para criar departamentos nesta empresa." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const department = await createCompanyDepartment(companyId, parsed.data.name);
    await recordAdminAuditLog({
      action: "department.created",
      actorUserId: sessionResult.user.id,
      category: "companies",
      companyId,
      ipAddress: getClientIpAddress(request.headers),
      resourceId: department.id,
      resourceLabel: department.name,
      resourceType: "department",
      workspaceId: department.id,
    });
    return NextResponse.json({ department }, { headers: NO_STORE, status: 201 });
  } catch (error) {
    if (error instanceof CompanyMutationError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    logRouteError(error, {
      category: "departments",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to create company department.",
      metadata: { companyId },
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível criar o departamento." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
