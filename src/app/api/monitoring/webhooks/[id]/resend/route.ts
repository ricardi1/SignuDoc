import { NextResponse } from "next/server";

import { AdminAuditAccessError } from "@/lib/admin-audit";
import { getAuthSession } from "@/lib/auth/server";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import { resendWorkspaceWebhookDelivery } from "@/lib/webhooks";
import { WorkspaceError } from "@/lib/workspaces";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const ipAddress = getClientIpAddress(request.headers);
    const result = await resendWorkspaceWebhookDelivery(
      id,
      session.user.id,
      ipAddress,
    );

    return NextResponse.json(
      {
        message:
          result.outcome === "delivered"
            ? "Webhook entregue com sucesso."
            : "Nova tentativa executada. O envio foi reagendado para retentativa.",
        ok: true,
        outcome: result.outcome,
      },
      { status: 200 },
    );
  } catch (error) {
    if (
      error instanceof AdminAuditAccessError ||
      error instanceof WorkspaceError
    ) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    logRouteError(error, {
      category: "monitoring_webhook_resend",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to resend webhook delivery.",
      path: getRequestPathname(request),
    });
    return NextResponse.json(
      { error: "Não foi possível reenviar a entrega de webhook." },
      { status: 500 },
    );
  }
}
