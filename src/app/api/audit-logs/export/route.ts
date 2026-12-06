import { NextResponse } from "next/server";

import {
  AdminAuditAccessError,
  exportAdminAuditLogsCsv,
  recordAdminAuditLog,
} from "@/lib/admin-audit";
import { getAuthSession } from "@/lib/auth/server";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";

function parseEpochParam(raw: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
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
    const companyId = url.searchParams.get("companyId");
    const workspaceId = url.searchParams.get("workspaceId");
    const category = url.searchParams.get("category");

    const csv = await exportAdminAuditLogsCsv(session.user.id, {
      actorUserId: url.searchParams.get("actorUserId"),
      category,
      companyId,
      from: parseEpochParam(url.searchParams.get("from")),
      search: url.searchParams.get("search"),
      to: parseEpochParam(url.searchParams.get("to")),
      workspaceId,
    });

    await recordAdminAuditLog({
      action: "audit.csv_exported",
      actorUserId: session.user.id,
      category: "documents",
      companyId: companyId && companyId !== "ALL" ? companyId : null,
      ipAddress: getClientIpAddress(request.headers),
      metadata: { category: category || "ALL" },
      resourceId: "auditoria-lgpd.csv",
      resourceLabel: "auditoria-lgpd.csv",
      resourceType: "audit_export",
      workspaceId: workspaceId && workspaceId !== "ALL" ? workspaceId : null,
    });

    const today = new Date().toISOString().slice(0, 10);
    return new NextResponse(csv, {
      headers: {
        "Content-Disposition": `attachment; filename="auditoria-lgpd-${today}.csv"`,
        "Content-Type": "text/csv; charset=utf-8",
      },
      status: 200,
    });
  } catch (error) {
    if (error instanceof AdminAuditAccessError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }
    logRouteError(error, {
      category: "admin_audit_logs_export",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to export admin audit logs CSV.",
      path: getRequestPathname(request),
    });
    return NextResponse.json(
      { error: "Não foi possível exportar o CSV de auditoria." },
      { status: 500 },
    );
  }
}
