import { NextResponse } from "next/server";

import { recordAdminAuditLog } from "@/lib/admin-audit";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb, queryMany } from "@/lib/db/connection";
import { ReminderMutationError, sendManualEnvelopeNudge } from "@/lib/reminders";
import { logRouteError } from "@/lib/security/logging";
import {
  getClientIpAddress,
  getRequestPathname,
  getRequestUserAgent,
} from "@/lib/security/request";
import { resolveActiveWorkspaceFromRequest } from "@/lib/workspace-context";

const NO_STORE = { "cache-control": "private, no-store" };

type Context = { params: Promise<{ batchKey: string }> };

function resolveBatchCooldownSeconds(): number {
  const raw = process.env.BATCH_REMINDER_COOLDOWN_MINUTES?.trim();
  const parsed = raw ? Number.parseInt(raw, 10) : 60;
  const minutes = Number.isFinite(parsed) && parsed >= 1 ? Math.min(parsed, 10080) : 60;
  return minutes * 60;
}

export async function POST(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const session = sessionResult;
  const { batchKey: rawBatchKey } = await context.params;
  let batchKey: string;
  try {
    batchKey = decodeURIComponent(rawBatchKey).trim();
  } catch {
    return NextResponse.json(
      { error: "Chave de lote inválida." },
      { headers: NO_STORE, status: 400 },
    );
  }

  if (!batchKey) {
    return NextResponse.json(
      { error: "Informe o lote (batchKey)." },
      { headers: NO_STORE, status: 400 },
    );
  }

  const database = getDb();
  const ipAddress = getClientIpAddress(request.headers);
  const userAgent = getRequestUserAgent(request.headers);

  try {
    const { activeWorkspace } = await resolveActiveWorkspaceFromRequest(
      session.user.id,
      request,
      database,
    );

    const nowUnix = Math.floor(Date.now() / 1000);
    const cooldownSeconds = resolveBatchCooldownSeconds();
    const minCutoff = nowUnix - cooldownSeconds;

    const pendingEnvelopes = await queryMany<{
      id: string;
      lastNudgedAt: number | null;
      userId: string;
    }>(
      database,
      `
        SELECT
          e.id,
          e.user_id AS "userId",
          MAX(s.last_nudged_at)::bigint AS "lastNudgedAt"
        FROM public.envelopes e
        LEFT JOIN public.signers s
          ON s.envelope_id = e.id AND s.status = 'notified'
        WHERE e.workspace_id = $1
          AND e.batch_key = $2
          AND e.status = 'sent'
          AND (e.expires_at IS NULL OR e.expires_at > $3)
        GROUP BY e.id, e.user_id
        ORDER BY e.created_at ASC
        LIMIT 200
      `,
      [activeWorkspace.id, batchKey, nowUnix],
    );

    let reminded = 0;
    let skippedCooldown = 0;
    let failed = 0;

    for (const env of pendingEnvelopes) {
      if (env.lastNudgedAt !== null && Number(env.lastNudgedAt) > minCutoff) {
        skippedCooldown += 1;
        continue;
      }

      try {
        await sendManualEnvelopeNudge(
          env.userId,
          env.id,
          {
            ipAddress,
            senderEmail: session.user.email,
            senderName:
              typeof session.user.name === "string" && session.user.name.trim()
                ? session.user.name
                : session.user.email,
            userAgent,
          },
          { database },
        );
        reminded += 1;
      } catch (error) {
        if (error instanceof ReminderMutationError && error.statusCode === 429) {
          skippedCooldown += 1;
          continue;
        }
        failed += 1;
        logRouteError(error, {
          category: "batch_reminder_failure",
          ipAddress,
          message: "Failed to send batch reminder for envelope.",
          metadata: {
            batchKey,
            envelopeId: env.id,
            workspaceId: activeWorkspace.id,
          },
          path: getRequestPathname(request),
          userId: session.user.id,
        });
      }
    }

    await recordAdminAuditLog(
      {
        action: "batch.reminders_sent",
        actorUserId: session.user.id,
        category: "envelopes",
        ipAddress,
        metadata: { failed, reminded, skippedCooldown, totalPending: pendingEnvelopes.length },
        resourceId: batchKey,
        resourceLabel: batchKey,
        resourceType: "batch",
        workspaceId: activeWorkspace.id,
      },
      database,
    );

    return NextResponse.json(
      {
        batchKey,
        cooldownMinutes: Math.round(cooldownSeconds / 60),
        failed,
        reminded,
        skippedCooldown,
        totalPending: pendingEnvelopes.length,
      },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    logRouteError(error, {
      category: "batch_reminder_failure",
      ipAddress,
      message: "Failed to process batch reminder request.",
      metadata: { batchKey },
      path: getRequestPathname(request),
      userId: session.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível reenviar os lembretes do lote." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
