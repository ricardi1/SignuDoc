import { NextResponse } from "next/server";

import {
  AdminAuditAccessError,
  recordAdminAuditLog,
  resolveAuditActorScope,
} from "@/lib/admin-audit";
import { getAuthSession } from "@/lib/auth/server";
import {
  getOperationalAlertConfig,
  listCronJobHeartbeats,
  listOperationalAlertLogsForActor,
  operationalAlertConfigSchema,
  upsertOperationalAlertConfig,
} from "@/lib/operational-alerts";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";

export async function GET(request: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  try {
    const scope = await resolveAuditActorScope(session.user.id);
    const url = new URL(request.url);
    const requestedCompanyId = url.searchParams.get("companyId");
    const effectiveCompanyId = scope.isGlobalAdmin
      ? requestedCompanyId && requestedCompanyId !== "GLOBAL" && requestedCompanyId !== "ALL"
        ? requestedCompanyId
        : null
      : requestedCompanyId && scope.allowedCompanyIds.includes(requestedCompanyId)
        ? requestedCompanyId
        : (scope.allowedCompanyIds[0] ?? null);

    const [config, logs, heartbeats] = await Promise.all([
      getOperationalAlertConfig(effectiveCompanyId),
      listOperationalAlertLogsForActor(
        session.user.id,
        effectiveCompanyId ?? "ALL",
      ),
      listCronJobHeartbeats(),
    ]);

    return NextResponse.json(
      {
        config,
        heartbeats,
        isGlobalAdmin: scope.isGlobalAdmin,
        logs,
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
      category: "monitoring_alerts_get",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to load operational alerts.",
      path: getRequestPathname(request),
    });
    return NextResponse.json(
      { error: "Não foi possível carregar os alertas operacionais." },
      { status: 500 },
    );
  }
}

export async function PUT(request: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  try {
    const scope = await resolveAuditActorScope(session.user.id);
    const body = await request.json().catch(() => ({}));
    const parsed = operationalAlertConfigSchema.safeParse(body);

    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message || "Dados inválidos.";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const targetCompanyId = parsed.data.companyId ?? null;
    if (!scope.isGlobalAdmin) {
      if (!targetCompanyId || !scope.allowedCompanyIds.includes(targetCompanyId)) {
        return NextResponse.json(
          {
            error:
              "Administradores de Empresa só podem configurar alertas das suas próprias empresas.",
          },
          { status: 403 },
        );
      }
    }

    const saved = await upsertOperationalAlertConfig(
      { ...parsed.data, companyId: targetCompanyId },
      session.user.id,
    );

    await recordAdminAuditLog({
      action: "alerts.config_updated",
      actorUserId: session.user.id,
      category: "companies",
      companyId: targetCompanyId,
      ipAddress: getClientIpAddress(request.headers),
      metadata: {
        cooldownMinutes: saved.cooldownMinutes,
        emailCount: saved.recipientEmails.length,
        hasWebhook: Boolean(saved.alertWebhookUrl),
      },
      resourceId: saved.id,
      resourceLabel: targetCompanyId ? `Empresa ${targetCompanyId}` : "Global",
      resourceType: "operational_alert_config",
    });

    return NextResponse.json(
      { config: saved, message: "Configurações de alertas salvas com sucesso." },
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
      category: "monitoring_alerts_put",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to save operational alert config.",
      path: getRequestPathname(request),
    });
    return NextResponse.json(
      { error: "Não foi possível salvar as configurações de alertas." },
      { status: 500 },
    );
  }
}
