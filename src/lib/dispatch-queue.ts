import {
  type DbPool,
  getDb,
  queryMany,
  queryOne,
} from "./db/connection.ts";
import { sendDraftEnvelope } from "./envelopes.ts";
import { logRouteError } from "./security/logging.ts";
import { EmailRateLimitError } from "./services/email.ts";
import { isMissingSchemaError } from "./settings.ts";

export const DEFAULT_DISPATCH_BATCH_SIZE = 15;
const MAX_DISPATCH_BATCH_SIZE = 100;

export function getDispatchBatchSize(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = env.DISPATCH_BATCH_SIZE?.trim();
  if (!raw) {
    return DEFAULT_DISPATCH_BATCH_SIZE;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return DEFAULT_DISPATCH_BATCH_SIZE;
  }
  return Math.min(parsed, MAX_DISPATCH_BATCH_SIZE);
}

export type DispatchDrainSummary = {
  batchSize: number;
  failed: number;
  processed: number;
  rateLimited?: boolean;
  retryAfterSeconds?: number;
  sent: number;
};

function sanitizeDispatchErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[email]")
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[cpf]")
    .slice(0, 240);
}

/**
 * Drains up to `DISPATCH_BATCH_SIZE` queued envelopes (`status = 'queued'`)
 * in FIFO order, sending invitation emails and updating status to `sent`.
 * Failures on individual envelopes are logged via `logRouteError` (without PII)
 * and recorded on `dispatch_error` without aborting the rest of the batch.
 */
export async function drainQueuedEnvelopes(options: {
  database?: DbPool;
  limit?: number;
} = {}): Promise<DispatchDrainSummary> {
  const database = options.database ?? getDb();
  const batchSize = options.limit ?? getDispatchBatchSize();

  let queuedRows: Array<{
    batchKey: string | null;
    id: string;
    requestGeolocation: boolean;
    requireWhatsappOtp: boolean;
    userId: string;
    workspaceId: string | null;
  }>;

  try {
    queuedRows = await queryMany(
      database,
      `
        SELECT
          id,
          user_id AS "userId",
          workspace_id AS "workspaceId",
          batch_key AS "batchKey",
          COALESCE(request_geolocation, false) AS "requestGeolocation",
          COALESCE(require_whatsapp_otp, false) AS "requireWhatsappOtp"
        FROM public.envelopes
        WHERE status = 'queued'
        ORDER BY COALESCE(queued_at, created_at) ASC, created_at ASC
        LIMIT $1
      `,
      [batchSize],
    );
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return { batchSize, failed: 0, processed: 0, sent: 0 };
    }
    throw error;
  }

  let sent = 0;
  let failed = 0;
  let rateLimited = false;
  let retryAfterSeconds: number | undefined;

  // Concorrência estritamente sequencial (1 envio por vez) para respeitar
  // os limites do Exchange Online (30 msg/min por caixa e 4 req simultâneas/app).
  for (const row of queuedRows) {
    try {
      const senderUser = await queryOne<{ email: string; name: string }>(
        database,
        `SELECT email, name FROM public."user" WHERE id = $1 LIMIT 1`,
        [row.userId],
      );

      // Transition queued -> draft momentarily so sendDraftEnvelope's transactional lock & checks apply
      const claimed = await database.query(
        `
          UPDATE public.envelopes
          SET status = 'draft', dispatch_attempts = COALESCE(dispatch_attempts, 0) + 1
          WHERE id = $1 AND status = 'queued'
        `,
        [row.id],
      );

      if ((claimed.rowCount ?? 0) === 0) {
        continue;
      }

      try {
        await sendDraftEnvelope(
          row.userId,
          row.id,
          {
            requestGeolocation: Boolean(row.requestGeolocation),
            requireWhatsappOtp: Boolean(row.requireWhatsappOtp),
            senderEmail: senderUser?.email ?? "api@signudoc.local",
            senderName: senderUser?.name ?? "SignuDoc",
          },
          { database },
        );

        await database.query(
          `UPDATE public.envelopes SET dispatch_error = NULL WHERE id = $1`,
          [row.id],
        );
        sent += 1;
      } catch (sendError) {
        // Restore to queued with error recorded so operators can inspect/retry
        const safeError = sanitizeDispatchErrorMessage(sendError);
        await database
          .query(
            `
              UPDATE public.envelopes
              SET status = 'queued', dispatch_error = $1
              WHERE id = $2 AND status = 'draft'
            `,
            [safeError, row.id],
          )
          .catch(() => undefined);

        throw sendError;
      }
    } catch (error) {
      if (error instanceof EmailRateLimitError) {
        rateLimited = true;
        retryAfterSeconds = error.retryAfterSeconds;
        console.warn(
          JSON.stringify({
            envelopeId: row.id,
            event: "dispatch_queue_rate_limited",
            retryAfterSeconds: error.retryAfterSeconds,
            workspaceId: row.workspaceId,
          }),
        );
        break;
      }

      failed += 1;
      logRouteError(error, {
        category: "dispatch_queue_failure",
        message: "Failed to dispatch queued envelope during cron drain.",
        metadata: {
          batchKey: row.batchKey,
          envelopeId: row.id,
          workspaceId: row.workspaceId,
        },
      });
    }
  }

  return {
    batchSize,
    failed,
    processed: queuedRows.length,
    ...(rateLimited ? { rateLimited: true, retryAfterSeconds } : {}),
    sent,
  };
}
