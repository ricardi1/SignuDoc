import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";

import { recordAdminAuditLog, resolveAuditActorScope } from "./admin-audit.ts";
import {
  type DbExecutor,
  getDb,
  queryMany,
  queryOne,
} from "./db/connection.ts";
import {
  recordCronJobHeartbeat,
  triggerOperationalAlert,
} from "./operational-alerts.ts";
import { isMissingSchemaError } from "./settings.ts";
import { resolveAppUrl } from "./utils/env.ts";
import {
  deliverSignedWebhook,
  signSignedWebhookBody,
} from "./webhook-delivery.ts";
import {
  openWebhookSecret,
  sealWebhookSecret,
} from "./webhooks/endpoints.ts";
import { parseWebhookUrl, WebhookUrlError } from "./webhooks/safe-post.ts";
import { canUserManageWorkspace, WorkspaceError } from "./workspaces.ts";

/**
 * Backoff exponencial das retentativas de webhook (em segundos):
 * 1 min -> 5 min -> 15 min -> 1 h -> 4 h -> 12 h
 */
export const WORKSPACE_WEBHOOK_BACKOFF_SECONDS = [
  60,
  5 * 60,
  15 * 60,
  60 * 60,
  4 * 60 * 60,
  12 * 60 * 60,
] as const;

export const WORKSPACE_WEBHOOK_MAX_ATTEMPTS = 6;

export function sanitizeWebhookErrorSummary(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/sk_[A-Za-z0-9_-]+/gi, "sk_[REDACTED]")
    .replace(/whsec_[A-Za-z0-9_-]+/gi, "whsec_[REDACTED]")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > 400 ? `${cleaned.slice(0, 397)}...` : cleaned;
}

export function computeNextWebhookRetryAt(
  attempts: number,
  nowSeconds: number,
): number | null {
  const idx = Math.max(0, attempts - 1);
  const delay = WORKSPACE_WEBHOOK_BACKOFF_SECONDS[idx];
  return delay === undefined ? null : nowSeconds + delay;
}

export const WORKSPACE_WEBHOOK_EVENTS = [
  "envelope.completed",
  "envelope.declined",
  "envelope.expired",
  "signer.signed",
] as const;

export type WorkspaceWebhookEvent = (typeof WORKSPACE_WEBHOOK_EVENTS)[number];
export type OutgoingWebhookEvent = WorkspaceWebhookEvent | "webhook.test";

export type WorkspaceWebhookRecord = {
  createdAt: number;
  events: WorkspaceWebhookEvent[];
  id: string;
  isActive: boolean;
  name: string;
  secret: string;
  url: string;
  workspaceId: string;
};

export type WorkspaceWebhookDeliveryRecord = {
  createdAt: number;
  envelopeId: string | null;
  event: string;
  id: string;
  responseBody: string | null;
  statusCode: number | null;
  success: boolean;
  webhookId: string;
};

const webhookUrlSchema = z
  .string()
  .trim()
  .url("Informe uma URL válida (ex.: https://api.suaempresa.com/webhook).")
  .refine(
    (value) => value.startsWith("https://") || value.startsWith("http://"),
    "A URL do webhook deve começar com https:// ou http://.",
  );

export const createWorkspaceWebhookSchema = z.object({
  events: z
    .array(z.enum(WORKSPACE_WEBHOOK_EVENTS))
    .min(1, "Selecione pelo menos um evento."),
  isActive: z.boolean().optional().default(true),
  name: z
    .string()
    .trim()
    .min(2, "Informe um nome com pelo menos 2 caracteres.")
    .max(80, "O nome pode ter no máximo 80 caracteres."),
  url: webhookUrlSchema,
});

export const updateWorkspaceWebhookSchema = z
  .object({
    events: z
      .array(z.enum(WORKSPACE_WEBHOOK_EVENTS))
      .min(1, "Selecione pelo menos um evento.")
      .optional(),
    isActive: z.boolean().optional(),
    name: z
      .string()
      .trim()
      .min(2, "Informe um nome com pelo menos 2 caracteres.")
      .max(80, "O nome pode ter no máximo 80 caracteres.")
      .optional(),
    url: webhookUrlSchema.optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.url !== undefined ||
      value.events !== undefined ||
      value.isActive !== undefined,
    { message: "Informe pelo menos um campo para atualizar." },
  );

function generateWebhookSecret(): string {
  return `whsec_${randomBytes(24).toString("hex")}`;
}

/**
 * Descriptografa o secret armazenado em `public.webhooks.secret`.
 * Mantém 100% de compatibilidade retroativa com secrets legados salvos em texto puro
 * (ex.: `whsec_...` já configurados antes da criptografia em repouso).
 */
export function resolveStoredWebhookSecret(storedSecret: string): string {
  const trimmed = storedSecret.trim();
  if (!trimmed || trimmed.startsWith("whsec_")) {
    return trimmed;
  }

  try {
    const opened = openWebhookSecret(trimmed);
    if (opened !== null) {
      return opened;
    }
  } catch {
    // Fallback seguro para registros legados não criptografados.
  }

  return trimmed;
}

export function maskWebhookSecret(storedOrPlainSecret: string): string {
  const plaintext = resolveStoredWebhookSecret(storedOrPlainSecret);
  if (plaintext.length <= 8) {
    return "****";
  }

  const tail = plaintext.slice(-4);
  return plaintext.startsWith("whsec_") ? `whsec_****${tail}` : `****${tail}`;
}

function validateWebhookEndpointUrl(rawUrl: string): string {
  try {
    return parseWebhookUrl(rawUrl).toString();
  } catch (error) {
    if (error instanceof WebhookUrlError) {
      throw new WorkspaceError(error.message, 400);
    }
    throw error;
  }
}

export function signWebhookPayload(
  payloadJson: string,
  secret: string,
): string {
  return signSignedWebhookBody(payloadJson, secret);
}

function normalizeBaseUrl(): string {
  const configured = resolveAppUrl()?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  return "";
}

function parseEvents(raw: unknown): WorkspaceWebhookEvent[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const allowed = new Set<string>(WORKSPACE_WEBHOOK_EVENTS);
  return raw.filter(
    (item): item is WorkspaceWebhookEvent =>
      typeof item === "string" && allowed.has(item),
  );
}

async function deliverSingleWebhook(
  webhook: {
    companyId?: string | null;
    id: string;
    secret: string;
    url: string;
    workspaceId?: string | null;
  },
  event: OutgoingWebhookEvent,
  envelopeId: string | null,
  payload: Record<string, unknown>,
  database: DbExecutor,
): Promise<WorkspaceWebhookDeliveryRecord> {
  const isTest = event === "webhook.test";
  const idempotencyKey =
    !isTest && envelopeId ? `${webhook.id}:${envelopeId}:${event}` : null;

  // Idempotência: evita entregas duplicadas para o mesmo webhook + envelope + evento
  if (idempotencyKey) {
    const existing = await queryOne<{
      createdAt: number | string;
      id: string;
      responseBody: string | null;
      status: string;
      statusCode: number | null;
      success: boolean | null;
    }>(
      database,
      `
        SELECT
          id,
          status,
          status_code AS "statusCode",
          response_body AS "responseBody",
          success,
          created_at AS "createdAt"
        FROM public.webhook_deliveries
        WHERE idempotency_key = $1
        LIMIT 1
      `,
      [idempotencyKey],
    ).catch(() => null);

    if (existing) {
      return {
        createdAt: Number(existing.createdAt) || Math.floor(Date.now() / 1000),
        envelopeId,
        event,
        id: existing.id,
        responseBody: existing.responseBody,
        statusCode: existing.statusCode,
        success: Boolean(existing.success),
        webhookId: webhook.id,
      };
    }
  }

  const deliveryId = `whd_${randomUUID()}`;
  const createdAt = Math.floor(Date.now() / 1000);
  const rawBody = JSON.stringify(payload);
  const maxAttempts = isTest ? 1 : WORKSPACE_WEBHOOK_MAX_ATTEMPTS;

  // 1. Persiste o registro inicialmente em 'delivering'
  await database
    .query(
      `
        INSERT INTO public.webhook_deliveries (
          id,
          endpoint_id,
          webhook_id,
          company_id,
          workspace_id,
          event_type,
          event,
          envelope_id,
          target_url,
          payload,
          status,
          attempts,
          max_attempts,
          idempotency_key,
          created_at,
          updated_at
        ) VALUES (
          $1, NULL, $2, $3, $4, $5, $5, $6, $7, $8, 'delivering', 0, $9, $10, $11, $11
        )
        ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
      `,
      [
        deliveryId,
        webhook.id,
        webhook.companyId ?? null,
        webhook.workspaceId ?? null,
        event,
        envelopeId,
        webhook.url,
        rawBody,
        maxAttempts,
        idempotencyKey,
        createdAt,
      ],
    )
    .catch((err: unknown) => {
      console.error("[webhooks] Erro ao criar registro inicial webhook_deliveries:", err);
    });

  // 2. Primeira tentativa imediata com timeout curto (8s) + X-SignuDoc-Delivery-Id
  const signingSecret = resolveStoredWebhookSecret(webhook.secret);
  const { responseBody, statusCode, success } = await deliverSignedWebhook({
    event,
    extraHeaders: {
      "X-SignuDoc-Delivery-Id": deliveryId,
    },
    payload: rawBody,
    secret: signingSecret,
    timeoutMs: 8_000,
    url: webhook.url,
  });

  const finishedAt = Math.floor(Date.now() / 1000);
  const errorSummary = success
    ? null
    : sanitizeWebhookErrorSummary(
        responseBody || (statusCode ? `HTTP ${statusCode}` : "Erro de rede/timeout"),
      );
  const nextStatus = success
    ? "delivered"
    : isTest
      ? "dead_letter"
      : "retrying";
  const nextAttemptAt =
    !success && !isTest ? computeNextWebhookRetryAt(1, finishedAt) : null;

  await database
    .query(
      `
        UPDATE public.webhook_deliveries
        SET
          status = $2,
          attempts = 1,
          next_attempt_at = $3,
          last_status_code = $4,
          last_http_status = $4,
          status_code = $4,
          last_error = $5,
          last_error_summary = $5,
          response_body = $6,
          success = $7,
          delivered_at = $8,
          updated_at = $9
        WHERE id = $1
      `,
      [
        deliveryId,
        nextStatus,
        nextAttemptAt,
        statusCode,
        errorSummary,
        responseBody ? responseBody.slice(0, 2000) : null,
        success,
        success ? finishedAt : null,
        finishedAt,
      ],
    )
    .catch((err: unknown) => {
      console.error("[webhooks] Erro ao atualizar webhook_deliveries:", err);
    });

  return {
    createdAt,
    envelopeId,
    event,
    id: deliveryId,
    responseBody,
    statusCode,
    success,
    webhookId: webhook.id,
  };
}

/**
 * Non-blocking outgoing webhook dispatcher for workspace webhooks.
 * Signs payload with HMAC-SHA256 (`X-SignuDoc-Signature: sha256=<hex>`),
 * uses a 10s timeout, and records results in `webhook_deliveries`.
 */
export async function dispatchWorkspaceWebhooks(
  event: WorkspaceWebhookEvent,
  envelopeId: string,
  database: DbExecutor = getDb(),
): Promise<void> {
  try {
    const envelope = await queryOne<{
      externalId: string | null;
      id: string;
      status: string;
      title: string;
      workspaceId: string | null;
    }>(
      database,
      `
        SELECT
          id,
          external_id AS "externalId",
          title,
          status,
          workspace_id AS "workspaceId"
        FROM envelopes
        WHERE id = $1
        LIMIT 1
      `,
      [envelopeId],
    );

    if (!envelope) {
      console.warn(
        "[webhooks] Envelope não encontrado ao disparar webhook:",
        { envelopeId, event },
      );
      return;
    }

    if (!envelope.workspaceId) {
      console.warn(
        "[webhooks] Envelope sem workspace_id; nenhum webhook será disparado:",
        { envelopeId: envelope.id, event },
      );
      return;
    }

    const hooks = await queryMany<{
      companyId: string | null;
      events: unknown;
      id: string;
      secret: string;
      url: string;
      workspaceId: string;
    }>(
      database,
      `
        SELECT
          w.id,
          w.url,
          w.secret,
          w.events,
          w.workspace_id AS "workspaceId",
          ws.company_id AS "companyId"
        FROM public.webhooks w
        LEFT JOIN public.workspaces ws ON ws.id = w.workspace_id
        WHERE w.workspace_id = $1 AND w.is_active = true
      `,
      [envelope.workspaceId],
    );

    const matchingHooks = hooks.filter((hook) =>
      parseEvents(hook.events).includes(event),
    );

    if (matchingHooks.length === 0) {
      console.log(
        "[webhooks] Nenhum webhook ativo configurado para o evento no workspace:",
        { envelopeId: envelope.id, event, workspaceId: envelope.workspaceId },
      );
      return;
    }

    console.log("[webhooks] Disparando webhooks do workspace:", {
      envelopeId: envelope.id,
      event,
      webhookCount: matchingHooks.length,
      webhooks: matchingHooks.map((hook) => ({ id: hook.id, url: hook.url })),
      workspaceId: envelope.workspaceId,
    });

    const signers = await queryMany<{
      email: string;
      id: string;
      name: string;
      phone: string | null;
      role: string;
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
          role,
          status,
          signed_at AS "signedAt",
          tax_id AS "taxId",
          phone
        FROM signers
        WHERE envelope_id = $1
        ORDER BY sign_order ASC
      `,
      [envelopeId],
    );

    const baseUrl = normalizeBaseUrl();
    const payload = {
      envelope: {
        download_api_url: baseUrl
          ? `${baseUrl}/api/v1/envelopes/${envelope.id}/download`
          : `/api/v1/envelopes/${envelope.id}/download`,
        external_id: envelope.externalId,
        id: envelope.id,
        status: envelope.status,
        title: envelope.title,
        verify_url: baseUrl ? `${baseUrl}/verify` : "/verify",
      },
      event,
      signers: signers.map((signer) => ({
        email: signer.email,
        id: signer.id,
        name: signer.name,
        phone: signer.phone,
        role: signer.role,
        signed_at: signer.signedAt
          ? new Date(Number(signer.signedAt) * 1000).toISOString()
          : null,
        status: signer.status,
        tax_id: signer.taxId,
      })),
      timestamp: new Date().toISOString(),
      workspace_id: envelope.workspaceId,
    };

    await Promise.allSettled(
      matchingHooks.map((hook) =>
        deliverSingleWebhook(hook, event, envelope.id, payload, database),
      ),
    );
  } catch (error) {
    console.error(`[webhooks] Falha ao disparar evento ${event}:`, error);
  }
}

export async function listWorkspaceWebhooks(
  actorUserId: string,
  workspaceId: string,
  database: DbExecutor = getDb(),
): Promise<
  Array<
    WorkspaceWebhookRecord & { deliveries: WorkspaceWebhookDeliveryRecord[] }
  >
> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para visualizar webhooks deste departamento.",
      403,
    );
  }

  const hooks = await queryMany<{
    createdAt: number;
    events: unknown;
    id: string;
    isActive: boolean;
    name: string;
    secret: string;
    url: string;
    workspaceId: string;
  }>(
    database,
    `
      SELECT
        id,
        workspace_id AS "workspaceId",
        name,
        url,
        secret,
        events,
        is_active AS "isActive",
        created_at AS "createdAt"
      FROM webhooks
      WHERE workspace_id = $1
      ORDER BY created_at DESC, id DESC
    `,
    [workspaceId],
  );

  if (hooks.length === 0) {
    return [];
  }

  const deliveries = await queryMany<WorkspaceWebhookDeliveryRecord>(
    database,
    `
      SELECT
        id,
        webhook_id AS "webhookId",
        COALESCE(event, event_type) AS event,
        envelope_id AS "envelopeId",
        COALESCE(status_code, last_status_code) AS "statusCode",
        COALESCE(response_body, last_error) AS "responseBody",
        COALESCE(success, status = 'delivered') AS success,
        created_at AS "createdAt"
      FROM webhook_deliveries
      WHERE webhook_id = ANY($1::text[])
      ORDER BY created_at DESC
      LIMIT 100
    `,
    [hooks.map((hook) => hook.id)],
  );

  const byHook = new Map<string, WorkspaceWebhookDeliveryRecord[]>();
  for (const delivery of deliveries) {
    const list = byHook.get(delivery.webhookId) ?? [];
    if (list.length < 15) {
      list.push({
        ...delivery,
        createdAt: Number(delivery.createdAt),
      });
      byHook.set(delivery.webhookId, list);
    }
  }

  return hooks.map((hook) => ({
    createdAt: Number(hook.createdAt),
    deliveries: byHook.get(hook.id) ?? [],
    events: parseEvents(hook.events),
    id: hook.id,
    isActive: hook.isActive,
    name: hook.name,
    secret: maskWebhookSecret(hook.secret),
    url: hook.url,
    workspaceId: hook.workspaceId,
  }));
}

export async function createWorkspaceWebhook(
  actorUserId: string,
  workspaceId: string,
  rawInput: unknown,
  database: DbExecutor = getDb(),
): Promise<WorkspaceWebhookRecord> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para criar webhooks neste departamento.",
      403,
    );
  }

  const parsed = createWorkspaceWebhookSchema.safeParse(rawInput);

  if (!parsed.success) {
    throw new WorkspaceError(
      parsed.error.issues[0]?.message ?? "Dados do webhook inválidos.",
      400,
    );
  }

  const safeUrl = validateWebhookEndpointUrl(parsed.data.url);
  const id = `wh_${randomUUID()}`;
  const secret = generateWebhookSecret();
  const sealedSecret = sealWebhookSecret(secret);
  const createdAt = Math.floor(Date.now() / 1000);
  const uniqueEvents = Array.from(new Set(parsed.data.events));

  await database.query(
    `
      INSERT INTO webhooks (id, workspace_id, name, url, secret, events, is_active, created_at)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
    `,
    [
      id,
      workspaceId,
      parsed.data.name,
      safeUrl,
      sealedSecret,
      JSON.stringify(uniqueEvents),
      parsed.data.isActive,
      createdAt,
    ],
  );

  return {
    createdAt,
    events: uniqueEvents,
    id,
    isActive: parsed.data.isActive,
    name: parsed.data.name,
    secret,
    url: safeUrl,
    workspaceId,
  };
}

export async function updateWorkspaceWebhook(
  actorUserId: string,
  workspaceId: string,
  webhookId: string,
  rawInput: unknown,
  database: DbExecutor = getDb(),
): Promise<WorkspaceWebhookRecord> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para editar webhooks deste departamento.",
      403,
    );
  }

  const parsed = updateWorkspaceWebhookSchema.safeParse(rawInput);

  if (!parsed.success) {
    throw new WorkspaceError(
      parsed.error.issues[0]?.message ?? "Dados do webhook inválidos.",
      400,
    );
  }

  const existing = await queryOne<{
    createdAt: number;
    events: unknown;
    id: string;
    isActive: boolean;
    name: string;
    secret: string;
    url: string;
    workspaceId: string;
  }>(
    database,
    `
      SELECT
        id,
        workspace_id AS "workspaceId",
        name,
        url,
        secret,
        events,
        is_active AS "isActive",
        created_at AS "createdAt"
      FROM webhooks
      WHERE id = $1 AND workspace_id = $2
      LIMIT 1
    `,
    [webhookId, workspaceId],
  );

  if (!existing) {
    throw new WorkspaceError("Webhook não encontrado.", 404);
  }

  const nextName = parsed.data.name ?? existing.name;
  const nextUrl =
    parsed.data.url !== undefined
      ? validateWebhookEndpointUrl(parsed.data.url)
      : existing.url;
  const nextEvents =
    parsed.data.events !== undefined
      ? Array.from(new Set(parsed.data.events))
      : parseEvents(existing.events);
  const nextIsActive = parsed.data.isActive ?? existing.isActive;

  await database.query(
    `
      UPDATE webhooks
      SET name = $1, url = $2, events = $3::jsonb, is_active = $4
      WHERE id = $5 AND workspace_id = $6
    `,
    [
      nextName,
      nextUrl,
      JSON.stringify(nextEvents),
      nextIsActive,
      webhookId,
      workspaceId,
    ],
  );

  return {
    createdAt: Number(existing.createdAt),
    events: nextEvents,
    id: existing.id,
    isActive: nextIsActive,
    name: nextName,
    secret: maskWebhookSecret(existing.secret),
    url: nextUrl,
    workspaceId: existing.workspaceId,
  };
}

export async function deleteWorkspaceWebhook(
  actorUserId: string,
  workspaceId: string,
  webhookId: string,
  database: DbExecutor = getDb(),
): Promise<void> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para excluir webhooks deste departamento.",
      403,
    );
  }

  const result = await database.query(
    `DELETE FROM webhooks WHERE id = $1 AND workspace_id = $2`,
    [webhookId, workspaceId],
  );

  if (!result.rowCount) {
    throw new WorkspaceError("Webhook não encontrado.", 404);
  }
}

export async function sendTestWorkspaceWebhook(
  actorUserId: string,
  workspaceId: string,
  webhookId: string,
  database: DbExecutor = getDb(),
): Promise<WorkspaceWebhookDeliveryRecord> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para testar webhooks deste departamento.",
      403,
    );
  }

  const webhook = await queryOne<{
    id: string;
    name: string;
    secret: string;
    url: string;
  }>(
    database,
    `
      SELECT id, name, url, secret
      FROM webhooks
      WHERE id = $1 AND workspace_id = $2
      LIMIT 1
    `,
    [webhookId, workspaceId],
  );

  if (!webhook) {
    throw new WorkspaceError("Webhook não encontrado.", 404);
  }

  const baseUrl = normalizeBaseUrl();
  const payload = {
    envelope: {
      download_api_url: baseUrl
        ? `${baseUrl}/api/v1/envelopes/env_teste/download`
        : "/api/v1/envelopes/env_teste/download",
      external_id: "teste-integracao",
      id: "env_teste",
      status: "completed",
      title: "Documento de Teste (SignuDoc)",
      verify_url: baseUrl ? `${baseUrl}/verify` : "/verify",
    },
    event: "webhook.test",
    signers: [
      {
        email: "signatario@exemplo.com.br",
        id: "sig_teste",
        name: "Signatário de Teste",
        role: "signer",
        signed_at: new Date().toISOString(),
        status: "signed",
      },
    ],
    timestamp: new Date().toISOString(),
    workspace_id: workspaceId,
  };

  return deliverSingleWebhook(
    { ...webhook, workspaceId },
    "webhook.test",
    null,
    payload,
    database,
  );
}

// ============================================================================
// Fila de Retentativa de Webhooks (Cron), Dead-Letter e Monitoramento
// ============================================================================

export type MonitoredWebhookDeliveryRecord = {
  attempts: number;
  companyId: string | null;
  companyName: string | null;
  createdAt: number;
  deliveredAt: number | null;
  envelopeId: string | null;
  eventType: string;
  id: string;
  lastErrorSummary: string | null;
  lastHttpStatus: number | null;
  maxAttempts: number;
  nextAttemptAt: number | null;
  status: "dead_letter" | "delivered" | "delivering" | "pending" | "retrying";
  targetUrl: string;
  updatedAt: number;
  webhookId: string | null;
  webhookName: string | null;
  workspaceId: string | null;
  workspaceName: string | null;
};

type DueDeliveryRow = {
  attempts: number;
  companyId: string | null;
  envelopeId: string | null;
  eventType: string;
  id: string;
  maxAttempts: number;
  payload: string | null;
  secret: string;
  targetUrl: string;
  webhookId: string;
  webhookName: string;
  workspaceId: string | null;
};

async function executeRetryForRow(
  row: DueDeliveryRow,
  database: DbExecutor,
): Promise<"dead_letter" | "delivered" | "retrying"> {
  const now = Math.floor(Date.now() / 1000);
  await database.query(
    `UPDATE public.webhook_deliveries SET status = 'delivering', updated_at = $2 WHERE id = $1`,
    [row.id, now],
  );

  const signingSecret = resolveStoredWebhookSecret(row.secret);
  const rawBody = row.payload || "{}";
  const { responseBody, statusCode, success } = await deliverSignedWebhook({
    event: row.eventType,
    extraHeaders: {
      "X-SignuDoc-Delivery-Id": row.id,
    },
    payload: rawBody,
    secret: signingSecret,
    timeoutMs: 8_000,
    url: row.targetUrl,
  });

  const finishedAt = Math.floor(Date.now() / 1000);
  const nextAttempts = (Number(row.attempts) || 0) + 1;
  const maxAttempts = Math.max(
    1,
    Number(row.maxAttempts) || WORKSPACE_WEBHOOK_MAX_ATTEMPTS,
  );
  const errorSummary = success
    ? null
    : sanitizeWebhookErrorSummary(
        responseBody || (statusCode ? `HTTP ${statusCode}` : "Erro de rede/timeout"),
      );

  if (success) {
    await database.query(
      `
        UPDATE public.webhook_deliveries
        SET
          status = 'delivered',
          attempts = $2,
          next_attempt_at = NULL,
          last_status_code = $3,
          last_http_status = $3,
          status_code = $3,
          last_error = NULL,
          last_error_summary = NULL,
          response_body = $4,
          success = true,
          delivered_at = $5,
          updated_at = $5
        WHERE id = $1
      `,
      [
        row.id,
        nextAttempts,
        statusCode,
        responseBody ? responseBody.slice(0, 2000) : null,
        finishedAt,
      ],
    );
    return "delivered";
  }

  const exhausted = nextAttempts >= maxAttempts;
  const nextStatus = exhausted ? "dead_letter" : "retrying";
  const nextAttemptAt = exhausted
    ? null
    : computeNextWebhookRetryAt(nextAttempts, finishedAt);

  await database.query(
    `
      UPDATE public.webhook_deliveries
      SET
        status = $2,
        attempts = $3,
        next_attempt_at = $4,
        last_status_code = $5,
        last_http_status = $5,
        status_code = $5,
        last_error = $6,
        last_error_summary = $6,
        response_body = $7,
        success = false,
        updated_at = $8
      WHERE id = $1
    `,
    [
      row.id,
      nextStatus,
      nextAttempts,
      nextAttemptAt,
      statusCode,
      errorSummary,
      responseBody ? responseBody.slice(0, 2000) : null,
      finishedAt,
    ],
  );

  if (exhausted) {
    await triggerOperationalAlert(
      {
        alertType: "webhook_dead_letter",
        companyId: row.companyId,
        message: `O webhook "${row.webhookName}" falhou após ${nextAttempts} tentativas para o evento ${row.eventType}. Último erro: ${errorSummary || "Indisponível"}.`,
        severity: "critical",
        sourceKey: `webhook:${row.webhookId}`,
        title: `Webhook em Dead-Letter (${row.webhookName})`,
        workspaceId: row.workspaceId,
      },
      database,
    );
  }

  return nextStatus;
}

/**
 * Processa entregas pendentes ou agendadas para retentativa no cron (`CRON_SECRET`).
 */
export async function drainWorkspaceWebhookRetries(
  database: DbExecutor = getDb(),
  limit = 25,
): Promise<{
  deadLettered: number;
  delivered: number;
  processed: number;
  retrying: number;
}> {
  let delivered = 0;
  let retrying = 0;
  let deadLettered = 0;

  try {
    const now = Math.floor(Date.now() / 1000);
    const dueRows = await queryMany<DueDeliveryRow>(
      database,
      `
        SELECT
          wd.id,
          wd.webhook_id AS "webhookId",
          w.name AS "webhookName",
          w.secret,
          COALESCE(wd.target_url, w.url) AS "targetUrl",
          COALESCE(wd.company_id, ws.company_id) AS "companyId",
          COALESCE(wd.workspace_id, w.workspace_id) AS "workspaceId",
          COALESCE(wd.event, wd.event_type) AS "eventType",
          wd.envelope_id AS "envelopeId",
          wd.payload,
          wd.attempts,
          COALESCE(wd.max_attempts, 6) AS "maxAttempts"
        FROM public.webhook_deliveries wd
        JOIN public.webhooks w ON w.id = wd.webhook_id
        LEFT JOIN public.workspaces ws ON ws.id = w.workspace_id
        WHERE wd.webhook_id IS NOT NULL
          AND wd.status IN ('pending', 'retrying')
          AND (wd.next_attempt_at IS NULL OR wd.next_attempt_at <= $1)
        ORDER BY COALESCE(wd.next_attempt_at, wd.created_at) ASC
        LIMIT $2
      `,
      [now, limit],
    );

    for (const row of dueRows) {
      const outcome = await executeRetryForRow(row, database);
      if (outcome === "delivered") delivered += 1;
      else if (outcome === "dead_letter") deadLettered += 1;
      else retrying += 1;
    }

    await recordCronJobHeartbeat(
      "webhook_retries",
      "ok",
      {
        deadLettered,
        delivered,
        processed: dueRows.length,
        retrying,
      },
      database,
    );

    return {
      deadLettered,
      delivered,
      processed: dueRows.length,
      retrying,
    };
  } catch (error) {
    if (!isMissingSchemaError(error)) {
      await recordCronJobHeartbeat(
        "webhook_retries",
        "error",
        { error: error instanceof Error ? error.message.slice(0, 160) : "Erro" },
        database,
      );
    }
    return { deadLettered, delivered, processed: 0, retrying };
  }
}

export async function getWorkspaceWebhookMonitoringData(
  actorUserId: string,
  filters: {
    companyId?: string | null;
    limit?: number;
    status?: string | null;
  } = {},
  database: DbExecutor = getDb(),
): Promise<{
  deliveries: MonitoredWebhookDeliveryRecord[];
  kpis: {
    deadLetterCount: number;
    deliveriesLast24h: number;
    queuedEnvelopesCount: number;
    retryingCount: number;
  };
}> {
  const scope = await resolveAuditActorScope(actorUserId, database);
  const now = Math.floor(Date.now() / 1000);
  const since24h = now - 24 * 3600;

  const baseConds: string[] = ["wd.webhook_id IS NOT NULL"];
  const baseParams: unknown[] = [];

  if (!scope.isGlobalAdmin) {
    baseParams.push(scope.allowedCompanyIds);
    baseConds.push(
      `COALESCE(wd.company_id, ws.company_id) = ANY($${baseParams.length}::text[])`,
    );
  }

  if (filters.companyId && filters.companyId !== "ALL") {
    baseParams.push(filters.companyId);
    baseConds.push(
      `COALESCE(wd.company_id, ws.company_id) = $${baseParams.length}`,
    );
  }

  const baseWhere = `WHERE ${baseConds.join(" AND ")}`;

  try {
    const kpiParams = [...baseParams, since24h];
    const kpiRow = await queryOne<{
      deadLetterCount: string | number;
      deliveriesLast24h: string | number;
      retryingCount: string | number;
    }>(
      database,
      `
        SELECT
          COUNT(*) FILTER (WHERE wd.created_at >= $${kpiParams.length})::int AS "deliveriesLast24h",
          COUNT(*) FILTER (WHERE wd.status IN ('pending', 'retrying'))::int AS "retryingCount",
          COUNT(*) FILTER (WHERE wd.status IN ('dead_letter', 'failed'))::int AS "deadLetterCount"
        FROM public.webhook_deliveries wd
        LEFT JOIN public.webhooks w ON w.id = wd.webhook_id
        LEFT JOIN public.workspaces ws ON ws.id = COALESCE(wd.workspace_id, w.workspace_id)
        ${baseWhere}
      `,
      kpiParams,
    );

    const queueParams: unknown[] = [];
    const queueConds: string[] = ["e.status = 'queued'"];
    if (!scope.isGlobalAdmin) {
      queueParams.push(scope.allowedCompanyIds);
      queueConds.push(`w.company_id = ANY($${queueParams.length}::text[])`);
    }
    if (filters.companyId && filters.companyId !== "ALL") {
      queueParams.push(filters.companyId);
      queueConds.push(`w.company_id = $${queueParams.length}`);
    }
    const queueRow = await queryOne<{ queuedCount: string | number }>(
      database,
      `
        SELECT COUNT(*)::int AS "queuedCount"
        FROM public.envelopes e
        LEFT JOIN public.workspaces w ON w.id = e.workspace_id
        WHERE ${queueConds.join(" AND ")}
      `,
      queueParams,
    );

    const listConds = [...baseConds];
    const listParams = [...baseParams];
    if (filters.status && filters.status !== "ALL") {
      if (filters.status === "dead_letter") {
        listConds.push(`wd.status IN ('dead_letter', 'failed')`);
      } else if (filters.status === "retrying") {
        listConds.push(`wd.status IN ('pending', 'retrying')`);
      } else {
        listParams.push(filters.status);
        listConds.push(`wd.status = $${listParams.length}`);
      }
    }

    const limit = Math.min(100, Math.max(1, filters.limit ?? 50));
    listParams.push(limit);

    const rows = await queryMany<{
      attempts: number;
      companyId: string | null;
      companyName: string | null;
      createdAt: number | string;
      deliveredAt: number | string | null;
      envelopeId: string | null;
      eventType: string;
      id: string;
      lastErrorSummary: string | null;
      lastHttpStatus: number | null;
      maxAttempts: number;
      nextAttemptAt: number | string | null;
      status: string;
      targetUrl: string | null;
      updatedAt: number | string;
      webhookId: string | null;
      webhookName: string | null;
      workspaceId: string | null;
      workspaceName: string | null;
    }>(
      database,
      `
        SELECT
          wd.id,
          wd.webhook_id AS "webhookId",
          w.name AS "webhookName",
          COALESCE(wd.company_id, ws.company_id) AS "companyId",
          c.name AS "companyName",
          COALESCE(wd.workspace_id, w.workspace_id) AS "workspaceId",
          ws.name AS "workspaceName",
          wd.envelope_id AS "envelopeId",
          COALESCE(wd.event, wd.event_type) AS "eventType",
          COALESCE(wd.target_url, w.url) AS "targetUrl",
          wd.status,
          COALESCE(wd.attempts, 1) AS attempts,
          COALESCE(wd.max_attempts, 6) AS "maxAttempts",
          wd.next_attempt_at AS "nextAttemptAt",
          COALESCE(wd.last_http_status, wd.status_code, wd.last_status_code) AS "lastHttpStatus",
          COALESCE(wd.last_error_summary, left(wd.last_error, 400)) AS "lastErrorSummary",
          wd.delivered_at AS "deliveredAt",
          wd.created_at AS "createdAt",
          wd.updated_at AS "updatedAt"
        FROM public.webhook_deliveries wd
        LEFT JOIN public.webhooks w ON w.id = wd.webhook_id
        LEFT JOIN public.workspaces ws ON ws.id = COALESCE(wd.workspace_id, w.workspace_id)
        LEFT JOIN public.companies c ON c.id = COALESCE(wd.company_id, ws.company_id)
        WHERE ${listConds.join(" AND ")}
        ORDER BY wd.created_at DESC
        LIMIT $${listParams.length}
      `,
      listParams,
    );

    const deliveries: MonitoredWebhookDeliveryRecord[] = rows.map((r) => {
      const normalizedStatus =
        r.status === "failed"
          ? "dead_letter"
          : (r.status as MonitoredWebhookDeliveryRecord["status"]);
      return {
        attempts: Number(r.attempts) || 0,
        companyId: r.companyId,
        companyName: r.companyName,
        createdAt: Number(r.createdAt) || 0,
        deliveredAt: r.deliveredAt ? Number(r.deliveredAt) : null,
        envelopeId: r.envelopeId,
        eventType: r.eventType,
        id: r.id,
        lastErrorSummary: r.lastErrorSummary,
        lastHttpStatus: r.lastHttpStatus !== null ? Number(r.lastHttpStatus) : null,
        maxAttempts: Number(r.maxAttempts) || WORKSPACE_WEBHOOK_MAX_ATTEMPTS,
        nextAttemptAt: r.nextAttemptAt ? Number(r.nextAttemptAt) : null,
        status: normalizedStatus,
        targetUrl: r.targetUrl || "",
        updatedAt: Number(r.updatedAt) || Number(r.createdAt) || 0,
        webhookId: r.webhookId,
        webhookName: r.webhookName,
        workspaceId: r.workspaceId,
        workspaceName: r.workspaceName,
      };
    });

    return {
      deliveries,
      kpis: {
        deadLetterCount: Number(kpiRow?.deadLetterCount) || 0,
        deliveriesLast24h: Number(kpiRow?.deliveriesLast24h) || 0,
        queuedEnvelopesCount: Number(queueRow?.queuedCount) || 0,
        retryingCount: Number(kpiRow?.retryingCount) || 0,
      },
    };
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return {
        deliveries: [],
        kpis: {
          deadLetterCount: 0,
          deliveriesLast24h: 0,
          queuedEnvelopesCount: 0,
          retryingCount: 0,
        },
      };
    }
    throw error;
  }
}

export async function resendWorkspaceWebhookDelivery(
  deliveryId: string,
  actorUserId: string,
  ipAddress: string | null = null,
  database: DbExecutor = getDb(),
): Promise<{ outcome: "dead_letter" | "delivered" | "retrying" }> {
  const scope = await resolveAuditActorScope(actorUserId, database);
  const row = await queryOne<DueDeliveryRow>(
    database,
    `
      SELECT
        wd.id,
        wd.webhook_id AS "webhookId",
        w.name AS "webhookName",
        w.secret,
        COALESCE(wd.target_url, w.url) AS "targetUrl",
        COALESCE(wd.company_id, ws.company_id) AS "companyId",
        COALESCE(wd.workspace_id, w.workspace_id) AS "workspaceId",
        COALESCE(wd.event, wd.event_type) AS "eventType",
        wd.envelope_id AS "envelopeId",
        wd.payload,
        0 AS attempts,
        COALESCE(wd.max_attempts, 6) AS "maxAttempts"
      FROM public.webhook_deliveries wd
      JOIN public.webhooks w ON w.id = wd.webhook_id
      LEFT JOIN public.workspaces ws ON ws.id = w.workspace_id
      WHERE wd.id = $1 AND wd.webhook_id IS NOT NULL
      LIMIT 1
    `,
    [deliveryId],
  );

  if (!row) {
    throw new WorkspaceError("Entrega de webhook não encontrada.", 404);
  }
  if (
    !scope.isGlobalAdmin &&
    (!row.companyId || !scope.allowedCompanyIds.includes(row.companyId))
  ) {
    throw new WorkspaceError(
      "Você não tem permissão para reenviar esta entrega de webhook.",
      403,
    );
  }

  const now = Math.floor(Date.now() / 1000);
  await database.query(
    `
      UPDATE public.webhook_deliveries
      SET attempts = 0, status = 'pending', next_attempt_at = NULL, updated_at = $2
      WHERE id = $1
    `,
    [deliveryId, now],
  );

  const outcome = await executeRetryForRow({ ...row, attempts: 0 }, database);

  await recordAdminAuditLog(
    {
      action: "webhook.delivery_resent",
      actorUserId,
      category: "companies",
      companyId: row.companyId,
      ipAddress,
      metadata: { eventType: row.eventType, outcome },
      resourceId: deliveryId,
      resourceLabel: `${row.webhookName} (${row.eventType})`,
      resourceType: "webhook_delivery",
      workspaceId: row.workspaceId,
    },
    database,
  );

  return { outcome };
}

export async function reprocessFailedWorkspaceWebhookDeliveries(
  actorUserId: string,
  companyIdFilter: string | null = null,
  ipAddress: string | null = null,
  database: DbExecutor = getDb(),
): Promise<{ delivered: number; processed: number; retrying: number }> {
  const scope = await resolveAuditActorScope(actorUserId, database);
  const conds: string[] = [
    "wd.webhook_id IS NOT NULL",
    "wd.status IN ('dead_letter', 'failed', 'retrying', 'pending')",
  ];
  const params: unknown[] = [];

  if (!scope.isGlobalAdmin) {
    params.push(scope.allowedCompanyIds);
    conds.push(
      `COALESCE(wd.company_id, ws.company_id) = ANY($${params.length}::text[])`,
    );
  }
  if (companyIdFilter && companyIdFilter !== "ALL") {
    params.push(companyIdFilter);
    conds.push(`COALESCE(wd.company_id, ws.company_id) = $${params.length}`);
  }

  const rows = await queryMany<DueDeliveryRow>(
    database,
    `
      SELECT
        wd.id,
        wd.webhook_id AS "webhookId",
        w.name AS "webhookName",
        w.secret,
        COALESCE(wd.target_url, w.url) AS "targetUrl",
        COALESCE(wd.company_id, ws.company_id) AS "companyId",
        COALESCE(wd.workspace_id, w.workspace_id) AS "workspaceId",
        COALESCE(wd.event, wd.event_type) AS "eventType",
        wd.envelope_id AS "envelopeId",
        wd.payload,
        0 AS attempts,
        COALESCE(wd.max_attempts, 6) AS "maxAttempts"
      FROM public.webhook_deliveries wd
      JOIN public.webhooks w ON w.id = wd.webhook_id
      LEFT JOIN public.workspaces ws ON ws.id = w.workspace_id
      WHERE ${conds.join(" AND ")}
      ORDER BY wd.created_at DESC
      LIMIT 30
    `,
    params,
  );

  let delivered = 0;
  let retrying = 0;
  const now = Math.floor(Date.now() / 1000);

  for (const row of rows) {
    await database.query(
      `UPDATE public.webhook_deliveries SET attempts = 0, status = 'pending', next_attempt_at = NULL, updated_at = $2 WHERE id = $1`,
      [row.id, now],
    );
    const outcome = await executeRetryForRow({ ...row, attempts: 0 }, database);
    if (outcome === "delivered") delivered += 1;
    else retrying += 1;
  }

  await recordAdminAuditLog(
    {
      action: "webhook.deliveries_reprocessed",
      actorUserId,
      category: "companies",
      companyId: companyIdFilter && companyIdFilter !== "ALL" ? companyIdFilter : null,
      ipAddress,
      metadata: { delivered, processed: rows.length, retrying },
      resourceId: companyIdFilter || "all",
      resourceLabel: `${rows.length} entrega(s)`,
      resourceType: "webhook_delivery_batch",
    },
    database,
  );

  return { delivered, processed: rows.length, retrying };
}
