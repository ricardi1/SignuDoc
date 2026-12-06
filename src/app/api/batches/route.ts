import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb, queryMany } from "@/lib/db/connection";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import { isMissingSchemaError } from "@/lib/settings";
import { resolveActiveWorkspaceFromRequest } from "@/lib/workspace-context";

const NO_STORE = { "cache-control": "private, no-store" };

export type BatchSummaryItem = {
  batchKey: string;
  batchLabel: string;
  expired: number;
  failed: number;
  lastActivityAt: number;
  progressPercent: number;
  queued: number;
  sent: number;
  signed: number;
  total: number;
};

export async function GET(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const database = getDb();

  try {
    const { activeWorkspace } = await resolveActiveWorkspaceFromRequest(
      sessionResult.user.id,
      request,
      database,
    );
    const nowUnix = Math.floor(Date.now() / 1000);

    let batchRows: Array<{
      batchKey: string;
      batchLabel: string | null;
      expired: number | string;
      failed: number | string;
      lastActivityAt: number | string;
      queued: number | string;
      sent: number | string;
      signed: number | string;
      total: number | string;
    }> = [];

    let tiposRows: Array<{ value: string }> = [];
    let competenciasRows: Array<{ value: string }> = [];

    try {
      [batchRows, tiposRows, competenciasRows] = await Promise.all([
        queryMany<(typeof batchRows)[number]>(
          database,
          `
            SELECT
              batch_key AS "batchKey",
              MAX(batch_label) AS "batchLabel",
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'queued')::int AS queued,
              COUNT(*) FILTER (
                WHERE status = 'sent'
                  AND (expires_at IS NULL OR expires_at > $2)
              )::int AS sent,
              COUNT(*) FILTER (WHERE status = 'completed')::int AS signed,
              COUNT(*) FILTER (
                WHERE status = 'sent'
                  AND expires_at IS NOT NULL
                  AND expires_at <= $2
              )::int AS expired,
              COUNT(*) FILTER (
                WHERE status IN ('declined', 'voided')
                   OR (status = 'queued' AND dispatch_error IS NOT NULL)
              )::int AS failed,
              MAX(updated_at)::bigint AS "lastActivityAt"
            FROM public.envelopes
            WHERE workspace_id = $1
              AND batch_key IS NOT NULL
              AND batch_key <> ''
            GROUP BY batch_key
            ORDER BY MAX(updated_at) DESC
            LIMIT 100
          `,
          [activeWorkspace.id, nowUnix],
        ),
        queryMany<{ value: string }>(
          database,
          `
            SELECT DISTINCT (metadata->>'tipo_documento') AS value
            FROM public.envelopes
            WHERE workspace_id = $1
              AND metadata ? 'tipo_documento'
              AND COALESCE(metadata->>'tipo_documento', '') <> ''
            ORDER BY value ASC
            LIMIT 100
          `,
          [activeWorkspace.id],
        ),
        queryMany<{ value: string }>(
          database,
          `
            SELECT DISTINCT (metadata->>'competencia') AS value
            FROM public.envelopes
            WHERE workspace_id = $1
              AND metadata ? 'competencia'
              AND COALESCE(metadata->>'competencia', '') <> ''
            ORDER BY value DESC
            LIMIT 100
          `,
          [activeWorkspace.id],
        ),
      ]);
    } catch (error) {
      if (!isMissingSchemaError(error)) {
        throw error;
      }
    }

    const batches: BatchSummaryItem[] = batchRows.map((row) => {
      const total = Number(row.total) || 0;
      const signed = Number(row.signed) || 0;
      return {
        batchKey: row.batchKey,
        batchLabel: row.batchLabel?.trim() || row.batchKey,
        expired: Number(row.expired) || 0,
        failed: Number(row.failed) || 0,
        lastActivityAt: Number(row.lastActivityAt) || 0,
        progressPercent: total > 0 ? Math.round((signed / total) * 100) : 0,
        queued: Number(row.queued) || 0,
        sent: Number(row.sent) || 0,
        signed,
        total,
      };
    });

    return NextResponse.json(
      {
        batches,
        competencias: competenciasRows.map((r) => r.value),
        tiposDocumento: tiposRows.map((r) => r.value),
        workspaceId: activeWorkspace.id,
      },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    logRouteError(error, {
      category: "batches",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to list workspace batches.",
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível carregar os lotes do workspace." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
