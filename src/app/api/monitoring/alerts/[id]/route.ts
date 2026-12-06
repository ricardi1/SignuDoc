import { NextResponse } from "next/server";

import {
  AdminAuditAccessError,
  resolveAuditActorScope,
} from "@/lib/admin-audit";
import { getAuthSession } from "@/lib/auth/server";
import {
  type OperationalAlertStatus,
  updateOperationalAlertStatus,
} from "@/lib/operational-alerts";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  try {
    await resolveAuditActorScope(session.user.id);
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as {
      status?: string;
    };
    const nextStatus: OperationalAlertStatus =
      body.status === "resolved" ? "resolved" : "acknowledged";

    const updated = await updateOperationalAlertStatus(
      id,
      nextStatus,
      session.user.id,
    );
    if (!updated) {
      return NextResponse.json(
        { error: "Alerta não encontrado." },
        { status: 404 },
      );
    }

    return NextResponse.json(
      {
        message:
          nextStatus === "resolved"
            ? "Alerta marcado como resolvido."
            : "Alerta reconhecido.",
        ok: true,
        status: nextStatus,
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof AdminAuditAccessError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    logRouteError(error, {
      category: "monitoring_alerts_patch",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to update operational alert status.",
      path: getRequestPathname(request),
    });
    return NextResponse.json(
      { error: "Não foi possível atualizar o status do alerta." },
      { status: 500 },
    );
  }
}
