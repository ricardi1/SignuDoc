import { createHmac } from "node:crypto";

export type DeliverSignedWebhookInput = {
  event: string;
  extraHeaders?: Record<string, string>;
  payload: Record<string, unknown> | string;
  secret: string;
  timeoutMs?: number;
  url: string;
};

export type DeliverSignedWebhookResult = {
  rawBody: string;
  responseBody: string | null;
  signature: string;
  statusCode: number | null;
  success: boolean;
};

/**
 * Calcula a assinatura HMAC-SHA256 canônica do SignuDoc sobre os bytes UTF-8 exatos do payload.
 * Usa `secret.trim()` literalmente (ex.: `whsec_...`) sem decodificar base64 nem remover prefixo.
 */
export function signSignedWebhookBody(
  rawBody: string,
  secret: string,
): string {
  const normalizedSecret = secret.trim();
  const digest = createHmac("sha256", normalizedSecret)
    .update(Buffer.from(rawBody, "utf8"))
    .digest("hex");
  return `sha256=${digest}`;
}

/**
 * Helper único de entrega de webhooks do SignuDoc, usado tanto por `webhook.test`
 * quanto por todos os eventos reais de envelope (`envelope.sent`, `signer.signed`,
 * `envelope.completed`, `envelope.declined`, `envelope.expired`).
 *
 * Garante que os exatos mesmos bytes UTF-8 assinados no HMAC sejam enviados no body do fetch.
 */
export async function deliverSignedWebhook({
  event,
  extraHeaders,
  payload,
  secret,
  timeoutMs = 10_000,
  url,
}: DeliverSignedWebhookInput): Promise<DeliverSignedWebhookResult> {
  const rawBody =
    typeof payload === "string" ? payload : JSON.stringify(payload);
  const rawBodyBuffer = Buffer.from(rawBody, "utf8");
  const signature = signSignedWebhookBody(rawBody, secret);

  let statusCode: number | null = null;
  let responseBody: string | null = null;
  let success = false;

  try {
    const response = await fetch(url, {
      body: rawBodyBuffer,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "User-Agent": "SignuDoc-Webhooks/1.0",
        "X-SignuDoc-Event": event,
        "X-SignuDoc-Signature": signature,
        ...extraHeaders,
      },
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
    });

    statusCode = response.status;
    success = response.ok;
    const rawText = await response.text().catch(() => "");
    responseBody = rawText ? rawText.slice(0, 2000) : null;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Falha na requisição HTTP.";
    responseBody = message.slice(0, 2000);
    success = false;
  }

  return {
    rawBody,
    responseBody,
    signature,
    statusCode,
    success,
  };
}
