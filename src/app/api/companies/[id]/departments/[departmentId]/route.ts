import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import {
  CompanyMutationError,
  isCompanyAdmin,
  updateCompanyDepartment,
  updateDepartmentSchema,
} from "@/lib/companies";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";

const NO_STORE = { "cache-control": "private, no-store" };

type Context = { params: Promise<{ departmentId: string; id: string }> };

export async function PATCH(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { departmentId, id: companyId } = await context.params;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Não foi possível ler os dados enviados." },
      { headers: NO_STORE, status: 400 },
    );
  }

  const parsed = updateDepartmentSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados do departamento inválidos." },
      { headers: NO_STORE, status: 400 },
    );
  }

  try {
    if (!(await isCompanyAdmin(sessionResult.user.id, companyId))) {
      return NextResponse.json(
        { error: "Você não tem permissão para editar departamentos nesta empresa." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const department = await updateCompanyDepartment(
      companyId,
      departmentId,
      parsed.data,
    );
    if (!department) {
      return NextResponse.json(
        { error: "Departamento não encontrado nesta empresa." },
        { headers: NO_STORE, status: 404 },
      );
    }

    return NextResponse.json({ department }, { headers: NO_STORE, status: 200 });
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
      message: "Failed to update company department.",
      metadata: { companyId, departmentId },
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível atualizar o departamento." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
