// Evolution API WhatsApp integration (non-blocking).

import { normalizeBrazilPhone } from "./phone.ts";
import { readEnv, type EnvSource } from "./utils/env.ts";
import { getEffectiveWorkspaceSettings } from "./workspace-settings.ts";

type WhatsAppSendResult =
  | { ok: true }
  | { ok: false; skipped?: boolean };

function resolveEvolutionConfig(env: EnvSource = process.env): {
  apiKey: string;
  apiUrl: string;
  instanceName: string;
} | null {
  const apiUrl = readEnv(env, "EVOLUTION_API_URL")?.replace(/\/+$/, "");
  const apiKey = readEnv(env, "EVOLUTION_API_KEY");
  const instanceName = readEnv(env, "EVOLUTION_INSTANCE_NAME");

  if (!apiUrl || !apiKey || !instanceName) {
    return null;
  }

  return { apiKey, apiUrl, instanceName };
}

/**
 * Sends a text message via Evolution API.
 * - Silently skips when EVOLUTION_API_URL, EVOLUTION_API_KEY, or
 *   EVOLUTION_INSTANCE_NAME is not configured.
 * - Never throws: logs failures with console.error so WhatsApp issues never
 *   block Resend emails or envelope completion.
 */
export async function sendWhatsAppText(
  {
    number,
    text,
    workspaceId,
  }: {
    number: string | null | undefined;
    text: string;
    workspaceId?: string | null;
  },
  env: EnvSource = process.env,
): Promise<WhatsAppSendResult> {
  const config = workspaceId
    ? (await getEffectiveWorkspaceSettings(workspaceId, undefined, env))
        .evolution
    : resolveEvolutionConfig(env);
  if (!config) {
    return { ok: false, skipped: true };
  }

  const normalizedNumber = normalizeBrazilPhone(number);
  if (!normalizedNumber) {
    return { ok: false, skipped: true };
  }

  try {
    const endpoint = `${config.apiUrl}/message/sendText/${encodeURIComponent(config.instanceName)}`;
    console.log(
      `[WhatsApp] Enviando mensagem via Evolution API para ${normalizedNumber} (instância: ${config.instanceName})`,
    );
    const response = await fetch(endpoint, {
      body: JSON.stringify({
        number: normalizedNumber,
        text,
      }),
      headers: {
        apikey: config.apiKey,
        "content-type": "application/json",
      },
      method: "POST",
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      const responseText = await response.text().catch(() => "");
      console.error(
        `[WhatsApp] Falha ao enviar mensagem via Evolution API (HTTP ${response.status}): ${responseText.slice(0, 300)}`,
      );
      return { ok: false };
    }

    console.log(
      `[WhatsApp] Mensagem enviada com sucesso via Evolution API para ${normalizedNumber}`,
    );
    return { ok: true };
  } catch (error) {
    console.error(
      "[WhatsApp] Erro inesperado ao enviar mensagem via Evolution API:",
      error,
    );
    return { ok: false };
  }
}

export async function sendWhatsAppSigningInvitation(
  input: {
    envelopeTitle: string;
    isApprover?: boolean;
    isWitness?: boolean;
    phone: string | null | undefined;
    senderName: string;
    signerName: string;
    signingUrl: string;
    workspaceId?: string | null;
  },
  env: EnvSource = process.env,
): Promise<WhatsAppSendResult> {
  const action = input.isApprover
    ? "revisar e aprovar"
    : input.isWitness
      ? "assinar como testemunha"
      : "assinar";
  const text = [
    `Olá, ${input.signerName}!`,
    `${input.senderName} enviou o documento "${input.envelopeTitle}" para você ${action}.`,
    `Acesse o link abaixo para continuar:`,
    input.signingUrl,
  ].join("\n\n");

  return sendWhatsAppText(
    { number: input.phone, text, workspaceId: input.workspaceId },
    env,
  );
}

export async function sendWhatsAppSigningReminder(
  input: {
    envelopeTitle: string;
    isApprover?: boolean;
    phone: string | null | undefined;
    senderName: string;
    signerName: string;
    signingUrl: string;
    workspaceId?: string | null;
  },
  env: EnvSource = process.env,
): Promise<WhatsAppSendResult> {
  const action = input.isApprover ? "aprovação" : "assinatura";
  const text = [
    `Olá, ${input.signerName}!`,
    `Lembrete: o documento "${input.envelopeTitle}", enviado por ${input.senderName}, ainda aguarda sua ${action}.`,
    `Acesse o link abaixo para concluir:`,
    input.signingUrl,
  ].join("\n\n");

  return sendWhatsAppText(
    { number: input.phone, text, workspaceId: input.workspaceId },
    env,
  );
}

export async function sendWhatsAppEnvelopeCompleted(
  input: {
    downloadUrl?: string | null;
    envelopeTitle: string;
    phone: string | null | undefined;
    signerName: string;
    workspaceId?: string | null;
  },
  env: EnvSource = process.env,
): Promise<WhatsAppSendResult> {
  const lines = [
    `Olá, ${input.signerName}!`,
    `O documento "${input.envelopeTitle}" foi concluído por todas as partes.`,
  ];

  if (input.downloadUrl) {
    lines.push(`Você pode baixar a cópia assinada pelo link abaixo:\n${input.downloadUrl}`);
  } else {
    lines.push(
      `A cópia assinada e o certificado de auditoria foram enviados para o seu e-mail.`,
    );
  }

  return sendWhatsAppText(
    { number: input.phone, text: lines.join("\n\n"), workspaceId: input.workspaceId },
    env,
  );
}

export async function sendWhatsAppOtpCode(
  input: {
    code: string;
    envelopeTitle: string;
    expiresMinutes?: number;
    phone: string | null | undefined;
    signerName: string;
    workspaceId?: string | null;
  },
  env: EnvSource = process.env,
): Promise<WhatsAppSendResult> {
  const minutes = input.expiresMinutes ?? 10;
  const text = [
    `Olá, ${input.signerName}!`,
    `Seu código de verificação para assinar "${input.envelopeTitle}" é: *${input.code}*`,
    `Este código expira em ${minutes} minutos. Não compartilhe com terceiros.`,
  ].join("\n\n");

  return sendWhatsAppText(
    { number: input.phone, text, workspaceId: input.workspaceId },
    env,
  );
}
