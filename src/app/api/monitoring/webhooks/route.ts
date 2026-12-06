import { NextResponse } from "next/server";

import { AdminAuditAccessError } from "@/lib/admin-audit";
import { getAuthSession } from "@/lib/auth/server";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import { getWorkspaceWebhookMonitoringData } from "@/lib/webhooks";

export async function GET(request: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  try {
    const url = new URL(request.url);
    const companyId = url.searchParams.get("companyId");
    const status = url.searchParams.get("status");
    const limitRaw = Number(url.searchParams.get("limit") || 50);

    const data = await getWorkspaceWebhookMonitoringData(session.user.id, {
      companyId,
      limit: Number.isFinite(limitRaw) ? limitRaw : 50,
      status,
    });

    return NextResponse.json(data, { status: 200 });
  } catch (error) {
    if (error instanceof AdminAuditAccessError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    logRouteError(error, {
      category: "monitoring_webhooks_get",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to load webhook monitoring data.",
      path: getRequestPathname(request),
    });
    return NextResponse.json(
      { error: "Não foi possível carregar os dados de monitoramento." },
      { status: 500 },
    );
  }
}
