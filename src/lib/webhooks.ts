import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";

import {
  type DbExecutor,
  getDb,
  queryMany,
  queryOne,
} from "./db/connection.ts";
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
  webhook: { id: string; secret: string; url: string },
  event: OutgoingWebhookEvent,
  envelopeId: string | null,
  payload: Record<string, unknown>,
  database: DbExecutor,
): Promise<WorkspaceWebhookDeliveryRecord> {
  const deliveryId = `whd_${randomUUID()}`;
  const createdAt = Math.floor(Date.now() / 1000);
  const signingSecret = resolveStoredWebhookSecret(webhook.secret);
  const { rawBody, responseBody, statusCode, success } =
    await deliverSignedWebhook({
      event,
      payload,
      secret: signingSecret,
      url: webhook.url,
    });

  await database
    .query(
      `
        INSERT INTO webhook_deliveries (
          id,
          endpoint_id,
          webhook_id,
          event_type,
          event,
          envelope_id,
          payload,
          status,
          attempts,
          last_status_code,
          status_code,
          last_error,
          response_body,
          success,
          created_at,
          delivered_at,
          updated_at
        ) VALUES (
          $1, NULL, $2, $3, $3, $4, $5, $6, 1, $7, $7, $8, $9, $10, $11, $12, $11
        )
      `,
      [
        deliveryId,
        webhook.id,
        event,
        envelopeId,
        rawBody,
        success ? "delivered" : "failed",
        statusCode,
        success ? null : responseBody,
        responseBody,
        success,
        createdAt,
        success ? createdAt : null,
      ],
    )
    .catch((err: unknown) => {
      console.error("[webhooks] Erro ao gravar webhook_deliveries:", err);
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
      events: unknown;
      id: string;
      secret: string;
      url: string;
    }>(
      database,
      `
        SELECT id, url, secret, events
        FROM public.webhooks
        WHERE workspace_id = $1 AND is_active = true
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

  return deliverSingleWebhook(webhook, "webhook.test", null, payload, database);
}
