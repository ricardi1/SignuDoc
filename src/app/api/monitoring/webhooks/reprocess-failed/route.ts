import { NextResponse } from "next/server";

import { AdminAuditAccessError } from "@/lib/admin-audit";
import { getAuthSession } from "@/lib/auth/server";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import { reprocessFailedWorkspaceWebhookDeliveries } from "@/lib/webhooks";

export async function POST(request: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      companyId?: string | null;
    };
    const ipAddress = getClientIpAddress(request.headers);
    const summary = await reprocessFailedWorkspaceWebhookDeliveries(
      session.user.id,
      body.companyId ?? null,
      ipAddress,
    );

    return NextResponse.json(
      {
        ...summary,
        message:
          summary.processed === 0
            ? "Nenhuma entrega com falha encontrada para reprocessamento."
            : `Reprocessamento concluído: ${summary.delivered} entregue(s) e ${summary.retrying} em retentativa.`,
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
      category: "monitoring_webhooks_reprocess",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to reprocess failed webhook deliveries.",
      path: getRequestPathname(request),
    });
    return NextResponse.json(
      { error: "Não foi possível reprocessar as falhas de webhook." },
      { status: 500 },
    );
  }
}
