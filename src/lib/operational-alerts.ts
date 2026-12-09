import { randomUUID } from "node:crypto";
import { z } from "zod";

import { isAdminUser } from "./auth/admin.ts";
import {
  type DbExecutor,
  getDb,
  queryMany,
  queryOne,
} from "./db/connection.ts";
import { createEmailService } from "./services/email.ts";
import { isMissingSchemaError } from "./settings.ts";
import { postWebhook } from "./webhooks/safe-post.ts";

export type OperationalAlertType =
  | "batch_high_failure"
  | "email_failure"
  | "queue_backlog"
  | "test_alert"
  | "webhook_dead_letter";

export type OperationalAlertStatus = "acknowledged" | "open" | "resolved";

export type OperationalAlertConfigRecord = {
  alertOnBatchHighFailure: boolean;
  alertOnEmailFailure: boolean;
  alertOnQueueBacklog: boolean;
  alertOnWebhookDeadLetter: boolean;
  alertWebhookUrl: string | null;
  companyId: string | null;
  cooldownMinutes: number;
  id: string | null;
  queueBacklogMinutes: number;
  recipientEmails: string[];
  updatedAt: number | null;
};

export type OperationalAlertLogRecord = {
  acknowledgedAt: number | null;
  acknowledgedBy: string | null;
  alertType: OperationalAlertType;
  companyId: string | null;
  companyName: string | null;
  createdAt: number;
  deliveredVia: string[];
  id: string;
  message: string;
  severity: "critical" | "info" | "warning";
  sourceKey: string;
  status: OperationalAlertStatus;
  title: string;
  workspaceId: string | null;
};

export type CronJobHeartbeatRecord = {
  jobName: string;
  lastRunAt: number;
  lastStatus: "error" | "ok";
  lastSummary: Record<string, unknown>;
  updatedAt: number;
};

export const operationalAlertConfigSchema = z.object({
  alertOnBatchHighFailure: z.boolean().default(true),
  alertOnEmailFailure: z.boolean().default(true),
  alertOnQueueBacklog: z.boolean().default(true),
  alertOnWebhookDeadLetter: z.boolean().default(true),
  alertWebhookUrl: z
    .string()
    .trim()
    .max(500)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null))
    .refine(
      (v) => v === null || v.startsWith("https://") || v.startsWith("http://"),
      "A URL de webhook de alerta deve começar com https:// ou http://.",
    ),
  companyId: z.string().trim().min(1).nullable().optional().default(null),
  cooldownMinutes: z.coerce.number().int().min(5).max(1440).default(30),
  queueBacklogMinutes: z.coerce.number().int().min(5).max(1440).default(30),
  recipientEmails: z
    .array(z.string().trim().email("Informe um e-mail válido."))
    .max(20)
    .default([]),
});

export type OperationalAlertConfigInput = z.infer<
  typeof operationalAlertConfigSchema
>;

const DEFAULT_ALERT_CONFIG: OperationalAlertConfigRecord = {
  alertOnBatchHighFailure: true,
  alertOnEmailFailure: true,
  alertOnQueueBacklog: true,
  alertOnWebhookDeadLetter: true,
  alertWebhookUrl: null,
  companyId: null,
  cooldownMinutes: 30,
  id: null,
  queueBacklogMinutes: 30,
  recipientEmails: [],
  updatedAt: null,
};

function parseStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
}

export async function getOperationalAlertConfig(
  companyId: string | null = null,
  database: DbExecutor = getDb(),
): Promise<OperationalAlertConfigRecord> {
  try {
    const row = companyId
      ? await queryOne<{
          alertOnBatchHighFailure: boolean;
          alertOnEmailFailure: boolean;
          alertOnQueueBacklog: boolean;
          alertOnWebhookDeadLetter: boolean;
          alertWebhookUrl: string | null;
          companyId: string | null;
          cooldownMinutes: number;
          id: string;
          queueBacklogMinutes: number;
          recipientEmails: unknown;
          updatedAt: number | string;
        }>(
          database,
          `
            SELECT
              id,
              company_id AS "companyId",
              recipient_emails AS "recipientEmails",
              alert_webhook_url AS "alertWebhookUrl",
              alert_on_webhook_dead_letter AS "alertOnWebhookDeadLetter",
              alert_on_email_failure AS "alertOnEmailFailure",
              alert_on_queue_backlog AS "alertOnQueueBacklog",
              queue_backlog_minutes AS "queueBacklogMinutes",
              alert_on_batch_high_failure AS "alertOnBatchHighFailure",
              cooldown_minutes AS "cooldownMinutes",
              updated_at AS "updatedAt"
            FROM public.operational_alert_configs
            WHERE company_id = $1
            LIMIT 1
          `,
          [companyId],
        )
      : await queryOne<{
          alertOnBatchHighFailure: boolean;
          alertOnEmailFailure: boolean;
          alertOnQueueBacklog: boolean;
          alertOnWebhookDeadLetter: boolean;
          alertWebhookUrl: string | null;
          companyId: string | null;
          cooldownMinutes: number;
          id: string;
          queueBacklogMinutes: number;
          recipientEmails: unknown;
          updatedAt: number | string;
        }>(
          database,
          `
            SELECT
              id,
              company_id AS "companyId",
              recipient_emails AS "recipientEmails",
              alert_webhook_url AS "alertWebhookUrl",
              alert_on_webhook_dead_letter AS "alertOnWebhookDeadLetter",
              alert_on_email_failure AS "alertOnEmailFailure",
              alert_on_queue_backlog AS "alertOnQueueBacklog",
              queue_backlog_minutes AS "queueBacklogMinutes",
              alert_on_batch_high_failure AS "alertOnBatchHighFailure",
              cooldown_minutes AS "cooldownMinutes",
              updated_at AS "updatedAt"
            FROM public.operational_alert_configs
            WHERE company_id IS NULL
            LIMIT 1
          `,
        );

    if (!row) {
      return { ...DEFAULT_ALERT_CONFIG, companyId };
    }

    return {
      alertOnBatchHighFailure: Boolean(row.alertOnBatchHighFailure),
      alertOnEmailFailure: Boolean(row.alertOnEmailFailure),
      alertOnQueueBacklog: Boolean(row.alertOnQueueBacklog),
      alertOnWebhookDeadLetter: Boolean(row.alertOnWebhookDeadLetter),
      alertWebhookUrl: row.alertWebhookUrl,
      companyId: row.companyId,
      cooldownMinutes: Number(row.cooldownMinutes) || 30,
      id: row.id,
      queueBacklogMinutes: Number(row.queueBacklogMinutes) || 30,
      recipientEmails: parseStringArray(row.recipientEmails),
      updatedAt: Number(row.updatedAt) || null,
    };
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return { ...DEFAULT_ALERT_CONFIG, companyId };
    }
    throw error;
  }
}

export async function upsertOperationalAlertConfig(
  input: OperationalAlertConfigInput,
  actorUserId: string,
  database: DbExecutor = getDb(),
): Promise<OperationalAlertConfigRecord> {
  const now = Math.floor(Date.now() / 1000);
  const existing = await getOperationalAlertConfig(input.companyId ?? null, database);
  const uniqueEmails = Array.from(
    new Set(input.recipientEmails.map((e) => e.trim().toLowerCase())),
  );

  if (existing.id) {
    await database.query(
      `
        UPDATE public.operational_alert_configs
        SET
          recipient_emails = $2::jsonb,
          alert_webhook_url = $3,
          alert_on_webhook_dead_letter = $4,
          alert_on_email_failure = $5,
          alert_on_queue_backlog = $6,
          queue_backlog_minutes = $7,
          alert_on_batch_high_failure = $8,
          cooldown_minutes = $9,
          updated_by = $10,
          updated_at = $11
        WHERE id = $1
      `,
      [
        existing.id,
        JSON.stringify(uniqueEmails),
        input.alertWebhookUrl ?? null,
        input.alertOnWebhookDeadLetter,
        input.alertOnEmailFailure,
        input.alertOnQueueBacklog,
        input.queueBacklogMinutes,
        input.alertOnBatchHighFailure,
        input.cooldownMinutes,
        actorUserId,
        now,
      ],
    );
  } else {
    const id = `oac_${randomUUID()}`;
    await database.query(
      `
        INSERT INTO public.operational_alert_configs (
          id,
          company_id,
          recipient_emails,
          alert_webhook_url,
          alert_on_webhook_dead_letter,
          alert_on_email_failure,
          alert_on_queue_backlog,
          queue_backlog_minutes,
          alert_on_batch_high_failure,
          cooldown_minutes,
          updated_by,
          updated_at
        ) VALUES (
          $1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11, $12
        )
      `,
      [
        id,
        input.companyId ?? null,
        JSON.stringify(uniqueEmails),
        input.alertWebhookUrl ?? null,
        input.alertOnWebhookDeadLetter,
        input.alertOnEmailFailure,
        input.alertOnQueueBacklog,
        input.queueBacklogMinutes,
        input.alertOnBatchHighFailure,
        input.cooldownMinutes,
        actorUserId,
        now,
      ],
    );
  }

  return getOperationalAlertConfig(input.companyId ?? null, database);
}

function isAlertEnabledInConfig(
  alertType: OperationalAlertType,
  config: OperationalAlertConfigRecord,
): boolean {
  switch (alertType) {
    case "webhook_dead_letter":
      return config.alertOnWebhookDeadLetter;
    case "email_failure":
      return config.alertOnEmailFailure;
    case "queue_backlog":
      return config.alertOnQueueBacklog;
    case "batch_high_failure":
      return config.alertOnBatchHighFailure;
    case "test_alert":
      return true;
  }
}

export async function triggerOperationalAlert(
  input: {
    alertType: OperationalAlertType;
    companyId?: string | null;
    forceSkipCooldown?: boolean;
    message: string;
    severity?: "critical" | "info" | "warning";
    sourceKey: string;
    title: string;
    workspaceId?: string | null;
  },
  database: DbExecutor = getDb(),
): Promise<{ deliveredVia: string[]; skippedByCooldown: boolean }> {
  try {
    const companyConfig = input.companyId
      ? await getOperationalAlertConfig(input.companyId, database)
      : null;
    const globalConfig = await getOperationalAlertConfig(null, database);

    const effectiveConfig =
      companyConfig &&
      (companyConfig.recipientEmails.length > 0 || companyConfig.alertWebhookUrl)
        ? companyConfig
        : globalConfig;

    if (!isAlertEnabledInConfig(input.alertType, effectiveConfig)) {
      return { deliveredVia: [], skippedByCooldown: false };
    }

    const now = Math.floor(Date.now() / 1000);
    const cooldownSeconds = Math.max(5, effectiveConfig.cooldownMinutes) * 60;

    if (!input.forceSkipCooldown) {
      const recent = await queryOne<{ createdAt: number | string }>(
        database,
        `
          SELECT created_at AS "createdAt"
          FROM public.operational_alert_logs
          WHERE alert_type = $1
            AND source_key = $2
            AND created_at >= $3
          ORDER BY created_at DESC
          LIMIT 1
        `,
        [input.alertType, input.sourceKey, now - cooldownSeconds],
      );
      if (recent) {
        return { deliveredVia: [], skippedByCooldown: true };
      }
    }

    const deliveredVia: string[] = [];
    const severity = input.severity ?? "warning";

    // 1. Disparo por e-mail (se configurado)
    if (effectiveConfig.recipientEmails.length > 0) {
      try {
        const emailService = createEmailService({
          companyId: input.companyId ?? null,
          workspaceId: input.workspaceId ?? null,
        });
        for (const recipient of effectiveConfig.recipientEmails) {
          await emailService
            .send({
              subject: `[SignuDoc Alerta] ${input.title}`,
              template: "test_email",
              textBody: `${input.title}\n\n${input.message}\n\nSeveridade: ${severity}\nData: ${new Date(now * 1000).toLocaleString("pt-BR")}`,
              to: recipient,
            })
            .catch(() => null);
        }
        deliveredVia.push("email");
      } catch {
        // Não derruba o fluxo caso o provedor de e-mail esteja indisponível
      }
    }

    // 2. Disparo por Webhook externo (Slack / Teams / Discord / Genérico JSON)
    if (effectiveConfig.alertWebhookUrl) {
      try {
        const webhookPayload = JSON.stringify({
          content: `**[SignuDoc]** ${input.title}\n${input.message}`,
          message: input.message,
          severity,
          source: "SignuDoc",
          text: `[SignuDoc] ${input.title} — ${input.message}`,
          timestamp: new Date(now * 1000).toISOString(),
          title: input.title,
          type: input.alertType,
        });
        const res = await postWebhook(
          effectiveConfig.alertWebhookUrl,
          {
            body: webhookPayload,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "User-Agent": "SignuDoc-Alerts/1.0",
            },
          },
          { timeoutMs: 8_000 },
        );
        if (res.ok) {
          deliveredVia.push("webhook");
        }
      } catch {
        // Ignora erro de entrega de alerta secundário
      }
    }

    await database.query(
      `
        INSERT INTO public.operational_alert_logs (
          id,
          company_id,
          workspace_id,
          alert_type,
          source_key,
          severity,
          title,
          message,
          delivered_via,
          status,
          created_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, 'open', $10
        )
      `,
      [
        `oal_${randomUUID()}`,
        input.companyId ?? null,
        input.workspaceId ?? null,
        input.alertType,
        input.sourceKey,
        severity,
        input.title.slice(0, 180),
        input.message.slice(0, 600),
        JSON.stringify(deliveredVia),
        now,
      ],
    );

    return { deliveredVia, skippedByCooldown: false };
  } catch (error) {
    if (!isMissingSchemaError(error)) {
      console.error("[operational-alerts] Falha ao disparar alerta:", {
        alertType: input.alertType,
        message: error instanceof Error ? error.message : String(error),
      });
    }
    return { deliveredVia: [], skippedByCooldown: false };
  }
}

export async function recordCronJobHeartbeat(
  jobName: string,
  status: "error" | "ok",
  summary: Record<string, unknown> = {},
  database: DbExecutor = getDb(),
): Promise<void> {
  try {
    const now = Math.floor(Date.now() / 1000);
    await database.query(
      `
        INSERT INTO public.cron_job_heartbeats (
          job_name,
          last_run_at,
          last_status,
          last_summary,
          updated_at
        ) VALUES ($1, $2, $3, $4::jsonb, $2)
        ON CONFLICT (job_name) DO UPDATE SET
          last_run_at = EXCLUDED.last_run_at,
          last_status = EXCLUDED.last_status,
          last_summary = EXCLUDED.last_summary,
          updated_at = EXCLUDED.updated_at
      `,
      [jobName, now, status, JSON.stringify(summary)],
    );
  } catch (error) {
    if (!isMissingSchemaError(error)) {
      console.error("[cron-heartbeat] Erro ao atualizar heartbeat:", {
        jobName,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

export async function listCronJobHeartbeats(
  database: DbExecutor = getDb(),
): Promise<CronJobHeartbeatRecord[]> {
  try {
    const rows = await queryMany<{
      jobName: string;
      lastRunAt: number | string;
      lastStatus: string;
      lastSummary: unknown;
      updatedAt: number | string;
    }>(
      database,
      `
        SELECT
          job_name AS "jobName",
          last_run_at AS "lastRunAt",
          last_status AS "lastStatus",
          last_summary AS "lastSummary",
          updated_at AS "updatedAt"
        FROM public.cron_job_heartbeats
        ORDER BY job_name ASC
      `,
    );

    return rows.map((r) => ({
      jobName: r.jobName,
      lastRunAt: Number(r.lastRunAt) || 0,
      lastStatus: r.lastStatus === "error" ? "error" : "ok",
      lastSummary:
        r.lastSummary && typeof r.lastSummary === "object"
          ? (r.lastSummary as Record<string, unknown>)
          : {},
      updatedAt: Number(r.updatedAt) || 0,
    }));
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return [];
    }
    throw error;
  }
}

export async function listOperationalAlertLogsForActor(
  actorUserId: string,
  companyIdFilter?: string | null,
  database: DbExecutor = getDb(),
): Promise<OperationalAlertLogRecord[]> {
  const isGlobal = await isAdminUser(actorUserId, database);
  const params: unknown[] = [];
  const conditions: string[] = [];

  if (!isGlobal) {
    const adminRows = await queryMany<{ companyId: string }>(
      database,
      `
        SELECT company_id AS "companyId"
        FROM public.company_members
        WHERE user_id = $1 AND role = 'company_admin'
      `,
      [actorUserId],
    ).catch(() => []);
    const adminCompanyIds = adminRows.map((c) => c.companyId);
    if (adminCompanyIds.length === 0) {
      return [];
    }
    params.push(adminCompanyIds);
    conditions.push(`l.company_id = ANY($${params.length}::text[])`);
  }

  if (companyIdFilter && companyIdFilter !== "ALL") {
    params.push(companyIdFilter);
    conditions.push(`l.company_id = $${params.length}`);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  try {
    const rows = await queryMany<{
      acknowledgedAt: number | string | null;
      acknowledgedBy: string | null;
      alertType: string;
      companyId: string | null;
      companyName: string | null;
      createdAt: number | string;
      deliveredVia: unknown;
      id: string;
      message: string;
      severity: string;
      sourceKey: string;
      status: string;
      title: string;
      workspaceId: string | null;
    }>(
      database,
      `
        SELECT
          l.id,
          l.company_id AS "companyId",
          c.name AS "companyName",
          l.workspace_id AS "workspaceId",
          l.alert_type AS "alertType",
          l.source_key AS "sourceKey",
          l.severity,
          l.title,
          l.message,
          l.delivered_via AS "deliveredVia",
          l.status,
          l.acknowledged_by AS "acknowledgedBy",
          l.acknowledged_at AS "acknowledgedAt",
          l.created_at AS "createdAt"
        FROM public.operational_alert_logs l
        LEFT JOIN public.companies c ON c.id = l.company_id
        ${whereClause}
        ORDER BY l.created_at DESC
        LIMIT 50
      `,
      params,
    );

    return rows.map((r) => ({
      acknowledgedAt: r.acknowledgedAt ? Number(r.acknowledgedAt) : null,
      acknowledgedBy: r.acknowledgedBy,
      alertType: r.alertType as OperationalAlertType,
      companyId: r.companyId,
      companyName: r.companyName,
      createdAt: Number(r.createdAt) || 0,
      deliveredVia: parseStringArray(r.deliveredVia),
      id: r.id,
      message: r.message,
      severity:
        r.severity === "critical" || r.severity === "info"
          ? r.severity
          : "warning",
      sourceKey: r.sourceKey,
      status:
        r.status === "acknowledged" || r.status === "resolved"
          ? r.status
          : "open",
      title: r.title,
      workspaceId: r.workspaceId,
    }));
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return [];
    }
    throw error;
  }
}

export async function updateOperationalAlertStatus(
  alertId: string,
  status: OperationalAlertStatus,
  actorUserId: string,
  database: DbExecutor = getDb(),
): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const res = await database.query(
    `
      UPDATE public.operational_alert_logs
      SET status = $2, acknowledged_by = $3, acknowledged_at = $4
      WHERE id = $1
    `,
    [alertId, status, actorUserId, now],
  );
  return (res.rowCount ?? 0) > 0;
}

/**
 * Verificações periódicas de saúde executadas no cron:
 * 1. Fila de disparo represada (`envelopes.status = 'queued'` há mais de X minutos).
 * 2. Lotes com alta taxa de falha/recusa/expiração (>= 30% e >= 3 envelopes afetados).
 */
export async function runOperationalHealthChecks(
  database: DbExecutor = getDb(),
): Promise<{
  batchAlerts: number;
  queueBacklogAlerts: number;
}> {
  let queueBacklogAlerts = 0;
  let batchAlerts = 0;

  try {
    const globalCfg = await getOperationalAlertConfig(null, database);
    const now = Math.floor(Date.now() / 1000);
    const thresholdTs = now - Math.max(5, globalCfg.queueBacklogMinutes) * 60;

    // 1. Fila represada
    const backlogRow = await queryOne<{ staleCount: string | number }>(
      database,
      `
        SELECT COUNT(*)::int AS "staleCount"
        FROM public.envelopes
        WHERE status = 'queued'
          AND created_at <= $1
      `,
      [thresholdTs],
    );
    const staleCount = Number(backlogRow?.staleCount) || 0;
    if (staleCount > 0) {
      const triggered = await triggerOperationalAlert(
        {
          alertType: "queue_backlog",
          message: `Existem ${staleCount} envelope(s) aguardando na fila de disparo há mais de ${globalCfg.queueBacklogMinutes} minutos. Verifique se a rotina de cron está ativa.`,
          severity: "warning",
          sourceKey: "global:queue_backlog",
          title: `Fila de disparo represada (${staleCount} envelopes)`,
        },
        database,
      );
      if (!triggered.skippedByCooldown) {
        queueBacklogAlerts += 1;
      }
    }

    // 2. Lotes recentes (últimas 48h) com alta taxa de falha/expiração
    const problemBatches = await queryMany<{
      batchKey: string;
      companyId: string | null;
      failedCount: number | string;
      totalCount: number | string;
      workspaceId: string | null;
    }>(
      database,
      `
        SELECT
          e.batch_key AS "batchKey",
          e.workspace_id AS "workspaceId",
          w.company_id AS "companyId",
          COUNT(*)::int AS "totalCount",
          COUNT(*) FILTER (WHERE e.status IN ('declined', 'voided'))::int AS "failedCount"
        FROM public.envelopes e
        LEFT JOIN public.workspaces w ON w.id = e.workspace_id
        WHERE e.batch_key IS NOT NULL
          AND e.created_at >= $1
        GROUP BY e.batch_key, e.workspace_id, w.company_id
        HAVING COUNT(*) >= 5
          AND COUNT(*) FILTER (WHERE e.status IN ('declined', 'voided')) >= 3
      `,
      [now - 48 * 3600],
    );

    for (const batch of problemBatches) {
      const total = Number(batch.totalCount) || 0;
      const failed = Number(batch.failedCount) || 0;
      if (total > 0 && failed / total >= 0.3) {
        const pct = Math.round((failed / total) * 100);
        const triggered = await triggerOperationalAlert(
          {
            alertType: "batch_high_failure",
            companyId: batch.companyId,
            message: `O lote "${batch.batchKey}" apresentou ${failed} de ${total} envelopes recusados ou cancelados/expirados (${pct}%).`,
            severity: "warning",
            sourceKey: `batch:${batch.batchKey}`,
            title: `Alta taxa de falha/expiração no lote (${pct}%)`,
            workspaceId: batch.workspaceId,
          },
          database,
        );
        if (!triggered.skippedByCooldown) {
          batchAlerts += 1;
        }
      }
    }

    await recordCronJobHeartbeat(
      "operational_checks",
      "ok",
      { batchAlerts, queueBacklogAlerts },
      database,
    );
  } catch (error) {
    await recordCronJobHeartbeat(
      "operational_checks",
      "error",
      { error: error instanceof Error ? error.message.slice(0, 160) : "Erro" },
      database,
    );
  }

  return { batchAlerts, queueBacklogAlerts };
}
