import { randomUUID } from "node:crypto";

import { getEnv, type EnvSource } from "../utils/env.ts";
import { escapeHtml } from "../utils/html.ts";
import {
  extractEmailAddress,
  type EmailAddresses,
} from "./email-addresses.ts";
import type {
  EmailAttachment,
  EmailDeliveryResult,
  TransactionalEmailMessage,
} from "./email.ts";

export const MS_GRAPH_ENV_KEYS = [
  "MS_GRAPH_TENANT_ID",
  "MS_GRAPH_CLIENT_ID",
  "MS_GRAPH_CLIENT_SECRET",
] as const;

/**
 * Microsoft Graph `sendMail` enforces ~4 MB total JSON payload (~3 MB raw before
 * Base64 expansion). Above 2.8 MB we omit attachments and keep the secure
 * download links already present in the HTML body.
 */
export const MS_GRAPH_MAX_ATTACHMENT_BYTES = Math.floor(2.8 * 1024 * 1024);

const TOKEN_REFRESH_BUFFER_MS = 5 * 60 * 1000;
const GRAPH_REQUEST_TIMEOUT_MS = 20_000;

export class EmailRateLimitError extends Error {
  readonly retryAfterSeconds: number;
  readonly statusCode = 429;

  constructor(retryAfterSeconds: number, message?: string) {
    super(
      message ??
        `Limite de envio do Microsoft 365 atingido (HTTP 429). Tente novamente em ${String(retryAfterSeconds)}s.`,
    );
    this.name = "EmailRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class MicrosoftGraphEmailError extends Error {
  readonly graphErrorCode: string | null;
  readonly isAccessDenied: boolean;
  readonly statusCode: number;

  constructor(options: {
    graphErrorCode?: string | null;
    message: string;
    statusCode: number;
  }) {
    super(options.message);
    this.name = "MicrosoftGraphEmailError";
    this.statusCode = options.statusCode;
    this.graphErrorCode = options.graphErrorCode ?? null;
    const code = (options.graphErrorCode ?? "").toLowerCase();
    this.isAccessDenied =
      options.statusCode === 403 ||
      code === "erroraccessdenied" ||
      code === "errorsendasdenied" ||
      code === "authorization_requestdenied";
  }
}

type CachedToken = {
  accessToken: string;
  expiresAtMs: number;
};

const tokenCache = new Map<string, CachedToken>();
const inFlightTokenRequests = new Map<string, Promise<string>>();

export function clearMicrosoftGraphTokenCache(): void {
  tokenCache.clear();
  inFlightTokenRequests.clear();
}

function parseRetryAfterSeconds(headerValue: string | null): number {
  if (!headerValue) {
    return 60;
  }
  const trimmed = headerValue.trim();
  const numeric = Number.parseInt(trimmed, 10);
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.min(numeric, 3600);
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const diffSec = Math.ceil((dateMs - Date.now()) / 1000);
    if (diffSec > 0) {
      return Math.min(diffSec, 3600);
    }
  }
  return 60;
}

function textToFallbackHtml(textBody: string): string {
  return textBody
    .split(/\r?\n\r?\n/)
    .map(
      (paragraph) =>
        `<p>${escapeHtml(paragraph).replace(/\r?\n/g, "<br />")}</p>`,
    )
    .join("");
}

type GraphErrorBody = {
  error?: {
    code?: unknown;
    message?: unknown;
  };
  error_description?: unknown;
};

function parseGraphErrorBody(rawText: string): {
  code: string | null;
  message: string | null;
} {
  try {
    const parsed = JSON.parse(rawText) as GraphErrorBody;
    const code =
      typeof parsed.error?.code === "string" ? parsed.error.code.trim() : null;
    const message =
      typeof parsed.error?.message === "string"
        ? parsed.error.message.trim()
        : typeof parsed.error_description === "string"
          ? parsed.error_description.trim()
          : null;
    return { code, message };
  } catch {
    return { code: null, message: rawText.trim().slice(0, 240) || null };
  }
}

export function formatMicrosoftGraphErrorForUser(
  error: unknown,
  senderMailbox?: string,
): string {
  if (error instanceof EmailRateLimitError) {
    return error.message;
  }
  if (error instanceof MicrosoftGraphEmailError) {
    if (error.isAccessDenied) {
      const mailboxHint = senderMailbox ? ` (${senderMailbox})` : "";
      return `Acesso negado pelo Microsoft 365${mailboxHint} [${error.graphErrorCode ?? "403"}]. Verifique se a caixa compartilhada existe e está incluída no grupo de segurança RBAC autorizado para o aplicativo no Exchange Online.`;
    }
    return error.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "Não foi possível enviar o e-mail pelo Microsoft Graph.";
}

async function fetchAccessToken(
  credentials: {
    clientId: string;
    clientSecret: string;
    tenantId: string;
  },
  fetchImpl: typeof fetch,
  forceRefresh = false,
): Promise<string> {
  const cacheKey = `${credentials.tenantId}:${credentials.clientId}`;
  const now = Date.now();

  if (!forceRefresh) {
    const cached = tokenCache.get(cacheKey);
    if (cached && cached.expiresAtMs - TOKEN_REFRESH_BUFFER_MS > now) {
      return cached.accessToken;
    }
  } else {
    tokenCache.delete(cacheKey);
  }

  const existingPromise = inFlightTokenRequests.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const tokenPromise = (async () => {
    const url = `https://login.microsoftonline.com/${encodeURIComponent(credentials.tenantId)}/oauth2/v2.0/token`;
    const body = new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      grant_type: "client_credentials",
      scope: "https://graph.microsoft.com/.default",
    });

    const response = await fetchImpl(url, {
      body: body.toString(),
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      method: "POST",
      signal: AbortSignal.timeout(GRAPH_REQUEST_TIMEOUT_MS),
    });

    const rawText = await response.text().catch(() => "");

    if (!response.ok) {
      const parsed = parseGraphErrorBody(rawText);
      throw new MicrosoftGraphEmailError({
        graphErrorCode: parsed.code,
        message: `Falha na autenticação OAuth 2.0 do Microsoft Graph (HTTP ${String(response.status)}): ${parsed.message ?? "verifique MS_GRAPH_TENANT_ID, MS_GRAPH_CLIENT_ID e MS_GRAPH_CLIENT_SECRET."}`,
        statusCode: response.status,
      });
    }

    let payload: { access_token?: unknown; expires_in?: unknown };
    try {
      payload = JSON.parse(rawText) as {
        access_token?: unknown;
        expires_in?: unknown;
      };
    } catch {
      throw new MicrosoftGraphEmailError({
        message: "Resposta inválida ao obter token OAuth 2.0 do Microsoft Graph.",
        statusCode: 502,
      });
    }

    if (typeof payload.access_token !== "string" || !payload.access_token) {
      throw new MicrosoftGraphEmailError({
        message: "Token OAuth 2.0 ausente na resposta do Microsoft Entra ID.",
        statusCode: 502,
      });
    }

    const expiresInSeconds =
      typeof payload.expires_in === "number" &&
      Number.isFinite(payload.expires_in) &&
      payload.expires_in > 0
        ? payload.expires_in
        : 3600;

    tokenCache.set(cacheKey, {
      accessToken: payload.access_token,
      expiresAtMs: Date.now() + expiresInSeconds * 1000,
    });

    return payload.access_token;
  })();

  inFlightTokenRequests.set(cacheKey, tokenPromise);

  try {
    return await tokenPromise;
  } finally {
    inFlightTokenRequests.delete(cacheKey);
  }
}

function buildGraphAttachments(
  attachments: readonly EmailAttachment[] | undefined,
  template: string,
): Array<{
  "@odata.type": "#microsoft.graph.fileAttachment";
  contentBytes: string;
  contentType: string;
  name: string;
}> | undefined {
  if (!attachments || attachments.length === 0) {
    return undefined;
  }

  const totalBytes = attachments.reduce(
    (sum, item) => sum + item.content.byteLength,
    0,
  );

  if (totalBytes > MS_GRAPH_MAX_ATTACHMENT_BYTES) {
    console.warn(
      JSON.stringify({
        event: "email_attachments_omitted_size_limit",
        maxBytes: MS_GRAPH_MAX_ATTACHMENT_BYTES,
        provider: "microsoft_graph",
        template,
        totalBytes,
      }),
    );
    return undefined;
  }

  return attachments.map((attachment) => ({
    "@odata.type": "#microsoft.graph.fileAttachment",
    contentBytes: Buffer.from(attachment.content).toString("base64"),
    contentType: attachment.contentType || "application/octet-stream",
    name: attachment.filename,
  }));
}

export async function sendViaMicrosoftGraph(options: {
  config: EmailAddresses;
  env?: EnvSource;
  fetchImpl?: typeof fetch;
  message: TransactionalEmailMessage;
}): Promise<EmailDeliveryResult> {
  const { config, env = process.env, fetchImpl = fetch, message } = options;
  const emailEnv = getEnv(env).email;

  const tenantId = emailEnv.msGraphTenantId;
  const clientId = emailEnv.msGraphClientId;
  const clientSecret = emailEnv.msGraphClientSecret;

  if (!tenantId || !clientId || !clientSecret) {
    throw new MicrosoftGraphEmailError({
      message:
        "Credenciais do Microsoft Graph não configuradas (MS_GRAPH_TENANT_ID, MS_GRAPH_CLIENT_ID, MS_GRAPH_CLIENT_SECRET).",
      statusCode: 500,
    });
  }

  const senderMailbox = extractEmailAddress(config.senderAddress);
  if (!senderMailbox || !senderMailbox.includes("@")) {
    throw new MicrosoftGraphEmailError({
      message:
        "E-mail remetente inválido ou ausente para envio via Microsoft Graph. Configure sender_email na empresa ou MS_GRAPH_DEFAULT_SENDER.",
      statusCode: 400,
    });
  }

  const replyToRaw = message.replyTo ?? config.supportAddress ?? null;
  const replyToAddress = replyToRaw ? extractEmailAddress(replyToRaw) : null;
  const graphAttachments = buildGraphAttachments(
    message.attachments,
    message.template,
  );

  const htmlContent =
    message.htmlBody && message.htmlBody.trim().length > 0
      ? message.htmlBody
      : textToFallbackHtml(message.textBody);

  const payload = {
    message: {
      ...(graphAttachments ? { attachments: graphAttachments } : {}),
      body: {
        content: htmlContent,
        contentType: "HTML",
      },
      ...(replyToAddress && replyToAddress.includes("@")
        ? {
            replyTo: [
              {
                emailAddress: {
                  address: replyToAddress,
                },
              },
            ],
          }
        : {}),
      subject: message.subject,
      toRecipients: [
        {
          emailAddress: {
            address: extractEmailAddress(message.to),
          },
        },
      ],
    },
    saveToSentItems: false,
  };

  const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(senderMailbox)}/sendMail`;
  const serializedPayload = JSON.stringify(payload);

  const dispatchOnce = async (forceRefreshToken: boolean) => {
    const accessToken = await fetchAccessToken(
      { clientId, clientSecret, tenantId },
      fetchImpl,
      forceRefreshToken,
    );

    return fetchImpl(url, {
      body: serializedPayload,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      method: "POST",
      signal: AbortSignal.timeout(GRAPH_REQUEST_TIMEOUT_MS),
    });
  };

  let response = await dispatchOnce(false);
  if (response.status === 401) {
    response = await dispatchOnce(true);
  }

  if (response.status === 429) {
    const retryAfterSeconds = parseRetryAfterSeconds(
      response.headers.get("retry-after"),
    );
    throw new EmailRateLimitError(retryAfterSeconds);
  }

  if (!response.ok) {
    const rawText = await response.text().catch(() => "");
    const parsed = parseGraphErrorBody(rawText);
    const code = parsed.code;
    const isDenied =
      response.status === 403 ||
      code?.toLowerCase() === "erroraccessdenied" ||
      code?.toLowerCase() === "errorsendasdenied";

    throw new MicrosoftGraphEmailError({
      graphErrorCode: code,
      message: isDenied
        ? `Acesso negado ao enviar por "${senderMailbox}" (${code ?? "403"}). Verifique se a caixa compartilhada existe e está no grupo de segurança RBAC autorizado no Exchange Online.`
        : `Falha ao enviar e-mail via Microsoft Graph (HTTP ${String(response.status)}${code ? ` / ${code}` : ""}): ${parsed.message ?? "erro desconhecido."}`,
      statusCode: response.status,
    });
  }

  const requestId =
    response.headers.get("request-id") ??
    response.headers.get("x-ms-request-id") ??
    `msgraph_${randomUUID()}`;

  return {
    accepted: [message.to],
    messageId: requestId,
    rejected: [],
  };
}
