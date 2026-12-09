import { NextResponse } from "next/server";
import { z } from "zod";

import { recordAdminAuditLog } from "@/lib/admin-audit";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getCompanyById, isCompanyAdmin } from "@/lib/companies";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import {
  createEmailService,
  EmailRateLimitError,
  formatMicrosoftGraphErrorForUser,
  isEmailNotConnectedError,
  MicrosoftGraphEmailError,
  resolveEmailDriver,
} from "@/lib/services/email";

const NO_STORE = { "cache-control": "private, no-store" };

type Context = { params: Promise<{ id: string }> };

const optionalEmailField = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((value) => {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  })
  .refine((value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), {
    message: "Informe um endereço de e-mail válido.",
  });

const testEmailBodySchema = z
  .object({
    replyToEmail: optionalEmailField.optional(),
    senderEmail: optionalEmailField.optional(),
    to: optionalEmailField.optional(),
  })
  .optional()
  .default({});

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function POST(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;

  let rawBody: unknown = {};
  const contentLength = request.headers.get("content-length");
  if (contentLength !== "0") {
    try {
      const text = await request.text();
      if (text.trim().length > 0) {
        rawBody = JSON.parse(text);
      }
    } catch {
      return NextResponse.json(
        { error: "Corpo JSON inválido." },
        { headers: NO_STORE, status: 400 },
      );
    }
  }

  const parsed = testEmailBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
      { headers: NO_STORE, status: 400 },
    );
  }

  try {
    if (!(await isCompanyAdmin(sessionResult.user.id, id))) {
      return NextResponse.json(
        { error: "Sem permissão para testar o envio de e-mail desta empresa." },
        { headers: NO_STORE, status: 403 },
      );
    }

    const company = await getCompanyById(id);
    if (!company) {
      return NextResponse.json(
        { error: "Empresa não encontrada." },
        { headers: NO_STORE, status: 404 },
      );
    }

    const recipient = parsed.data.to ?? sessionResult.user.email;
    if (!recipient) {
      return NextResponse.json(
        { error: "Informe um endereço de e-mail de destino para o teste." },
        { headers: NO_STORE, status: 400 },
      );
    }

    const senderOverride =
      parsed.data.senderEmail !== undefined
        ? parsed.data.senderEmail
        : company.senderEmail;
    const replyToOverride =
      parsed.data.replyToEmail !== undefined
        ? parsed.data.replyToEmail
        : company.replyToEmail;

    const driver = resolveEmailDriver();
    const emailService = createEmailService({
      companyId: company.id,
      replyTo: replyToOverride,
      senderEmail: senderOverride,
    });

    const effectiveSenderLabel =
      senderOverride?.trim() ||
      process.env.MS_GRAPH_DEFAULT_SENDER?.trim() ||
      "remetente padrão do sistema";
    const effectiveReplyToLabel = replyToOverride?.trim() || "padrão do sistema";
    const sentAt = new Date().toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo",
    });

    const subject = `[SignuDoc] E-mail de teste — ${company.name}`;
    const textBody = [
      `Teste de envio de e-mail concluído com sucesso para a empresa ${company.name}.`,
      "",
      `Provedor ativo: ${driver}`,
      `Remetente configurado: ${effectiveSenderLabel}`,
      `Reply-To configurado: ${effectiveReplyToLabel}`,
      `Data/hora: ${sentAt}`,
    ].join("\n");

    const htmlBody = [
      `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e293b; max-width: 560px; line-height: 1.6;">`,
      `  <h2 style="margin: 0 0 12px; font-size: 18px; color: #0f172a;">Teste de envio de e-mail</h2>`,
      `  <p style="margin: 0 0 12px;">Este é um e-mail de verificação enviado pelo <strong>SignuDoc</strong> para validar a configuração de envio da empresa <strong>${escapeHtml(company.name)}</strong>.</p>`,
      `  <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px;">`,
      `    <tr><td style="padding: 6px 0; color: #64748b;">Provedor</td><td style="padding: 6px 0; font-weight: 600;">${escapeHtml(driver)}</td></tr>`,
      `    <tr><td style="padding: 6px 0; color: #64748b;">Remetente</td><td style="padding: 6px 0; font-weight: 600;">${escapeHtml(effectiveSenderLabel)}</td></tr>`,
      `    <tr><td style="padding: 6px 0; color: #64748b;">Reply-To</td><td style="padding: 6px 0; font-weight: 600;">${escapeHtml(effectiveReplyToLabel)}</td></tr>`,
      `    <tr><td style="padding: 6px 0; color: #64748b;">Data/hora</td><td style="padding: 6px 0;">${escapeHtml(sentAt)}</td></tr>`,
      `  </table>`,
      `  <p style="margin: 16px 0 0; font-size: 12px; color: #64748b;">Se você recebeu esta mensagem, a caixa de correio compartilhada e as permissões de envio estão funcionando corretamente.</p>`,
      `</div>`,
    ].join("\n");

    const result = await emailService.send({
      htmlBody,
      replyTo: replyToOverride ?? undefined,
      subject,
      template: "test_email",
      textBody,
      to: recipient,
    });

    void recordAdminAuditLog({
      action: "company.test_email_sent",
      actorUserId: sessionResult.user.id,
      category: "companies",
      companyId: company.id,
      ipAddress: getClientIpAddress(request.headers),
      metadata: {
        driver,
        recipient,
        sender: senderOverride ?? null,
      },
      resourceId: company.id,
      resourceLabel: company.name,
      resourceType: "company",
    }).catch(() => {});

    return NextResponse.json(
      {
        driver,
        messageId: result.messageId ?? null,
        ok: true,
        sender: effectiveSenderLabel,
        to: recipient,
      },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    if (error instanceof EmailRateLimitError) {
      return NextResponse.json(
        {
          error: `Limite temporário de envios atingido no Microsoft 365. Tente novamente em ${error.retryAfterSeconds}s.`,
          retryAfterSeconds: error.retryAfterSeconds,
        },
        { headers: NO_STORE, status: 429 },
      );
    }

    if (error instanceof MicrosoftGraphEmailError) {
      const userMessage = formatMicrosoftGraphErrorForUser(
        error,
        parsed.data.senderEmail ?? undefined,
      );
      logRouteError(error, {
        category: "companies",
        ipAddress: getClientIpAddress(request.headers),
        message: "Microsoft Graph test email failed.",
        metadata: {
          companyId: id,
          graphCode: error.graphErrorCode ?? null,
          statusCode: error.statusCode,
        },
        path: getRequestPathname(request),
        userId: sessionResult.user.id,
      });
      return NextResponse.json(
        {
          code: error.graphErrorCode ?? null,
          error: userMessage,
        },
        {
          headers: NO_STORE,
          status: error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 502,
        },
      );
    }

    if (isEmailNotConnectedError(error)) {
      return NextResponse.json(
        {
          error:
            "O provedor de e-mail não está configurado no servidor. Verifique as variáveis de ambiente (EMAIL_PROVIDER / MS_GRAPH_* ou RESEND_API_KEY).",
        },
        { headers: NO_STORE, status: 503 },
      );
    }

    logRouteError(error, {
      category: "companies",
      ipAddress: getClientIpAddress(request.headers),
      message: "Company test email failed.",
      metadata: { companyId: id },
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });

    const fallbackMessage =
      error instanceof Error && error.message
        ? error.message
        : "Não foi possível enviar o e-mail de teste.";
    return NextResponse.json(
      { error: fallbackMessage },
      { headers: NO_STORE, status: 500 },
    );
  }
}
