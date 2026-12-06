import { NextResponse } from "next/server";

import {
  AdminAuditAccessError,
  listAdminAuditLogs,
} from "@/lib/admin-audit";
import { getAuthSession } from "@/lib/auth/server";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";

function parseEpochParam(raw: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  const ms = Date.parse(trimmed);
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

export async function GET(request: Request) {
  const session = await getAuthSession();
  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  try {
    const url = new URL(request.url);
    const limitRaw = Number(url.searchParams.get("limit") || 50);
    const offsetRaw = Number(url.searchParams.get("offset") || 0);

    const data = await listAdminAuditLogs(session.user.id, {
      actorUserId: url.searchParams.get("actorUserId"),
      category: url.searchParams.get("category"),
      companyId: url.searchParams.get("companyId"),
      from: parseEpochParam(url.searchParams.get("from")),
      limit: Number.isFinite(limitRaw) ? limitRaw : 50,
      offset: Number.isFinite(offsetRaw) ? offsetRaw : 0,
      search: url.searchParams.get("search"),
      to: parseEpochParam(url.searchParams.get("to")),
      workspaceId: url.searchParams.get("workspaceId"),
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
      category: "admin_audit_logs_get",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to list admin audit logs.",
      path: getRequestPathname(request),
    });
    return NextResponse.json(
      { error: "Não foi possível carregar a trilha de auditoria." },
      { status: 500 },
    );
  }
}
