import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb, queryMany, queryOne } from "@/lib/db/connection";
import { resolveEnvelopeViewerAccess } from "@/lib/envelope-access";
import { isEnvelopeExpired } from "@/lib/envelope-deadline";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import { listAuditEventsForEnvelope } from "@/lib/services/audit";
import { resolveActiveWorkspaceFromRequest } from "@/lib/workspace-context";

type EnvelopeSummaryRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

const NO_STORE = { "cache-control": "private, no-store" };

export async function GET(
  request: Request,
  context: EnvelopeSummaryRouteContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const session = sessionResult;
  const { id } = await context.params;
  const database = getDb();

  try {
    const { activeWorkspace } = await resolveActiveWorkspaceFromRequest(
      session.user.id,
      request,
      database,
    );

    const envelope = await queryOne<{
      completedAt: number | null;
      createdAt: number;
      declinedAt: number | null;
      expiresAt: number | null;
      id: string;
      sentAt: number | null;
      signedPdfKey: string | null;
      status: "completed" | "declined" | "draft" | "sent" | "voided";
      title: string;
      userId: string;
      voidedAt: number | null;
      workspaceId: string | null;
    }>(
      database,
      `
        SELECT
          id,
          user_id AS "userId",
          workspace_id AS "workspaceId",
          title,
          status,
          signed_pdf_key AS "signedPdfKey",
          sent_at AS "sentAt",
          completed_at AS "completedAt",
          declined_at AS "declinedAt",
          voided_at AS "voidedAt",
          expires_at AS "expiresAt",
          created_at AS "createdAt"
        FROM envelopes
        WHERE id = $1
          AND workspace_id = $2
        LIMIT 1
      `,
      [id, activeWorkspace.id],
    );

    if (!envelope) {
      return NextResponse.json(
        { error: "Envelope não encontrado neste workspace." },
        { headers: NO_STORE, status: 404 },
      );
    }

    const access = await resolveEnvelopeViewerAccess(
      session.user.id,
      id,
      database,
    );
    if (!access) {
      return NextResponse.json(
        { error: "Sem permissão para visualizar este envelope." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const [signers, auditEvents] = await Promise.all([
      queryMany<{
        email: string;
        id: string;
        lastNotifiedAt: number | null;
        lastNudgedAt: number | null;
        name: string;
        role: string | null;
        signedAt: number | null;
        status: string;
        taxId: string | null;
      }>(
        database,
        `
          SELECT
            id,
            name,
            email,
            COALESCE(role, 'signer') AS role,
            status,
            signed_at AS "signedAt",
            last_notified_at AS "lastNotifiedAt",
            last_nudged_at AS "lastNudgedAt",
            tax_id AS "taxId"
          FROM signers
          WHERE envelope_id = $1
          ORDER BY sign_order ASC, created_at ASC
        `,
        [id],
      ),
      listAuditEventsForEnvelope(id, database),
    ]);

    let webhookDeliveries: Array<{
      createdAt: number;
      error: string | null;
      event: string;
      id: string;
      statusCode: number | null;
      success: boolean;
    }> = [];

    try {
      const rows = envelope.workspaceId
        ? await queryMany<{
            createdAt: number | string;
            error: string | null;
            event: string;
            id: string;
            statusCode: number | null;
            success: boolean;
          }>(
            database,
            `
              SELECT
                wd.id,
                COALESCE(wd.event, wd.event_type, 'evento') AS event,
                COALESCE(wd.status_code, wd.last_status_code) AS "statusCode",
                COALESCE(wd.success, wd.status = 'delivered', false) AS success,
                COALESCE(wd.last_error, CASE WHEN COALESCE(wd.success, wd.status = 'delivered', false) THEN NULL ELSE wd.response_body END) AS error,
                wd.created_at AS "createdAt"
              FROM webhook_deliveries wd
              JOIN public.webhooks w ON w.id = wd.webhook_id
              WHERE wd.envelope_id = $1
                AND w.workspace_id = $2
              ORDER BY wd.created_at DESC
              LIMIT 25
            `,
            [id, envelope.workspaceId],
          )
        : [];

      webhookDeliveries = rows.map((row) => ({
        createdAt: Number(row.createdAt),
        error: row.error ? String(row.error).slice(0, 240) : null,
        event: row.event,
        id: row.id,
        statusCode: row.statusCode !== null ? Number(row.statusCode) : null,
        success: Boolean(row.success),
      }));
    } catch (error) {
      logRouteError(error, {
        category: "webhook",
        ipAddress: getClientIpAddress(request.headers),
        message: "Failed to load webhook deliveries for envelope summary.",
        metadata: { envelopeId: id },
        path: getRequestPathname(request),
        userId: sessionResult.user.id,
      });
      webhookDeliveries = [];
    }

    const nowUnix = Math.floor(Date.now() / 1000);
    const expired = isEnvelopeExpired(
      { expiresAt: envelope.expiresAt, status: envelope.status },
      nowUnix,
    );

    return NextResponse.json(
      {
        auditEvents: auditEvents.map((ev) => ({
          actorEmail: ev.actorEmail ?? null,
          actorRole: ev.actorEmail ? "user" : "system",
          createdAt: ev.createdAt,
          eventType: ev.event,
          id: ev.id,
          ipAddress: ev.ipAddress ?? null,
          metadata: ev.metadata ?? null,
        })),
        envelope: {
          canDownloadSigned:
            envelope.status === "completed" && Boolean(envelope.signedPdfKey),
          canVoid: envelope.status === "sent" && !expired,
          completedAt: envelope.completedAt,
          createdAt: envelope.createdAt,
          declinedAt: envelope.declinedAt,
          expired,
          expiresAt: envelope.expiresAt,
          id: envelope.id,
          sentAt: envelope.sentAt,
          status: envelope.status,
          title: envelope.title,
          voidedAt: envelope.voidedAt,
        },
        signers: signers.map((s) => ({
          email: s.email,
          id: s.id,
          lastNotifiedAt: s.lastNotifiedAt,
          lastNudgedAt: s.lastNudgedAt,
          name: s.name,
          role: s.role ?? "signer",
          signedAt: s.signedAt,
          status: s.status,
          taxId: s.taxId,
        })),
        webhookDeliveries,
      },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    logRouteError(error, {
      category: "envelope_summary_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while loading envelope drawer summary.",
      path: getRequestPathname(request),
      userId: session.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível carregar os detalhes deste envelope." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
