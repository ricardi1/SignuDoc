import { afterCommit, queryOne, type DbExecutor } from "../db/connection.ts";
import type { AuditEventType } from "../types/domain.ts";
import {
  dispatchWorkspaceWebhooks,
  WORKSPACE_WEBHOOK_EVENTS,
  type WorkspaceWebhookEvent,
} from "../webhooks.ts";
import { scheduleWebhookDrain } from "./deliver.ts";
import { webhookEventForAuditEvent } from "./events.ts";

// The outbox: recordAuditEvent calls this with the transaction it writes
// the audit row in, so a delivery exists exactly when its event does. The
// payload is built later, by the first try, from the envelope as it stands
// after the commit (see deliver.ts).
//
// On an install without webhook endpoints this is one INSERT ... SELECT
// over an empty table, which costs nothing worth measuring.

type DrainScheduler = () => void;

let drainScheduler: DrainScheduler = scheduleWebhookDrain;

/**
 * Who starts sending once new deliveries have committed. Tests replace it
 * to send on their own terms; null puts the default back.
 */
export function setWebhookDrainScheduler(scheduler: DrainScheduler | null) {
  drainScheduler = scheduler ?? scheduleWebhookDrain;
}

/** Starts sending what is due, after the response. */
export function requestWebhookDrain() {
  drainScheduler();
}

/**
 * How long an envelope.sent delivery waits, unclaimable, for its
 * invitation email. sendDraftEnvelope releases it the moment the email is
 * out, or deletes it if the email fails and the send is undone. The wait
 * only runs out if the function died in between, and then the envelope
 * did stay sent, so the delivery is right to go.
 */
export const SENT_HOLD_SECONDS = 10 * 60;

/**
 * Makes an envelope's held envelope.sent delivery due now and starts
 * sending. Called once the envelope is really out.
 */
export async function releaseSentWebhook(
  envelopeId: string,
  database: DbExecutor,
  now: number = Math.floor(Date.now() / 1000),
): Promise<void> {
  await database.query(
    `
      UPDATE webhook_deliveries
      SET next_attempt_at = $2, updated_at = $2
      WHERE envelope_id = $1 AND event_type = 'envelope.sent'
        AND status = 'pending' AND attempts = 0 AND next_attempt_at > $2
    `,
    [envelopeId, now],
  );
  drainScheduler();
}

export async function enqueueWebhookDeliveries(
  input: {
    auditEventId: string;
    createdAt: number;
    envelopeId: string;
    event: AuditEventType;
    metadata: Record<string, unknown> | null;
  },
  database: DbExecutor,
): Promise<number> {
  const type = webhookEventForAuditEvent(input.event);

  if (!type) {
    return 0;
  }

  // Strict multi-tenant isolation: resolve the envelope's workspace_id first.
  // Never enqueue legacy global `webhook_endpoints` (which have no workspace_id)
  // for workspace-scoped envelopes, and never broadcast if workspace_id is missing.
  const envelopeRow = await queryOne<{ workspaceId: string | null }>(
    database,
    `SELECT workspace_id AS "workspaceId" FROM envelopes WHERE id = $1 LIMIT 1`,
    [input.envelopeId],
  );

  if (!envelopeRow?.workspaceId) {
    console.warn(
      "[webhooks] Envelope sem workspace_id; ignorando disparo de webhooks para evitar vazamento multi-tenant:",
      { envelopeId: input.envelopeId, event: type },
    );
    return 0;
  }

  if (
    (WORKSPACE_WEBHOOK_EVENTS as readonly string[]).includes(type)
  ) {
    const workspaceEvent = type as WorkspaceWebhookEvent;
    afterCommit(database, () => {
      void dispatchWorkspaceWebhooks(workspaceEvent, input.envelopeId);
    });
  }

  return 0;
}
