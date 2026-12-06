import { NextResponse } from "next/server";

import {
  AdminAuditAccessError,
  recordAdminAuditLog,
  resolveAuditActorScope,
} from "@/lib/admin-audit";
import { getAuthSession } from "@/lib/auth/server";
import { triggerOperationalAlert } from "@/lib/operational-alerts";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";

export async function POST(request: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  try {
    const scope = await resolveAuditActorScope(session.user.id);
    const body = (await request.json().catch(() => ({}))) as {
      companyId?: string | null;
    };
    const companyId =
      body.companyId && body.companyId !== "GLOBAL" && body.companyId !== "ALL"
        ? body.companyId
        : null;

    if (!scope.isGlobalAdmin) {
      if (!companyId || !scope.allowedCompanyIds.includes(companyId)) {
        return NextResponse.json(
          { error: "Sem permissão para testar alertas desta empresa." },
          { status: 403 },
        );
      }
    }

    const result = await triggerOperationalAlert({
      alertType: "test_alert",
      companyId,
      forceSkipCooldown: true,
      message:
        "Este é um alerta operacional de teste disparado manualmente pelo painel de Configurações do SignuDoc.",
      severity: "info",
      sourceKey: `test:${companyId ?? "global"}`,
      title: "Alerta Operacional de Teste",
    });

    await recordAdminAuditLog({
      action: "alerts.test_sent",
      actorUserId: session.user.id,
      category: "companies",
      companyId,
      ipAddress: getClientIpAddress(request.headers),
      metadata: { deliveredVia: result.deliveredVia },
      resourceId: companyId ?? "global",
      resourceLabel: companyId ? `Empresa ${companyId}` : "Global",
      resourceType: "operational_alert_config",
    });

    return NextResponse.json(
      {
        deliveredVia: result.deliveredVia,
        message:
          result.deliveredVia.length > 0
            ? `Alerta de teste enviado via: ${result.deliveredVia.join(", ")}.`
            : "Alerta de teste registrado no histórico. Configure ao menos um e-mail ou webhook para recebê-lo externamente.",
        ok: true,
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
      category: "monitoring_alerts_test",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to send test operational alert.",
      path: getRequestPathname(request),
    });
    return NextResponse.json(
      { error: "Não foi possível enviar o alerta de teste." },
      { status: 500 },
    );
  }
}
