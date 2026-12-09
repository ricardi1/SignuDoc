import { type DbExecutor, getDb } from "./db/connection.ts";
import {
  renewRecipientDownloadLinks,
  type RenewedDownloadLinks,
} from "./downloads.ts";
import { getBranding } from "./settings.ts";
import { recordEmailSent } from "./services/audit.ts";
import { createEmailService, type EmailService } from "./services/email.ts";
import { withUserEmailLegalFooter } from "./services/email-legal-footer.ts";
import { RECIPIENT_DOWNLOAD_LINK_TTL_SECONDS } from "./types/domain.ts";
import { escapeHtml } from "./utils/html.ts";
import { resolveEnvelopeWorkspaceId } from "./workspace-settings.ts";

const TTL_DAYS = RECIPIENT_DOWNLOAD_LINK_TTL_SECONDS / (24 * 60 * 60);

/** Sends fresh download links to the signer an expired link belonged to. */
export async function sendFreshDownloadLinks(
  token: string,
  {
    database = getDb(),
    emailService,
  }: { database?: DbExecutor; emailService?: EmailService } = {},
): Promise<RenewedDownloadLinks> {
  const branding = await getBranding();

  return renewRecipientDownloadLinks(token, {
    database,
    async sendLinks({ envelope, evidenceUrl, signedUrl, signer }) {
      const workspaceId = emailService
        ? null
        : await resolveEnvelopeWorkspaceId(envelope.id, database).catch(
            () => null,
          );
      const resolvedEmailService =
        emailService ?? createEmailService({ workspaceId });
      const subject = `Novos links de download para "${envelope.title}"`;
      const textBody = [
        `Olá, ${signer.name},`,
        "",
        `Aqui estão os novos links de download para "${envelope.title}" no ${branding.productName}. Eles funcionam por ${String(TTL_DAYS)} dias.`,
        "",
        ...(signedUrl ? [`PDF assinado: ${signedUrl}`] : []),
        `Certificado: ${evidenceUrl}`,
        "",
        "Baixe e guarde os arquivos: eles são a sua cópia do registro.",
      ].join("\n");
      const htmlBody = [
        `<p>Olá, ${escapeHtml(signer.name)},</p>`,
        `<p>Aqui estão os novos links de download para &ldquo;${escapeHtml(envelope.title)}&rdquo; no ${escapeHtml(branding.productName)}. Eles funcionam por ${String(TTL_DAYS)} dias.</p>`,
        "<p>",
        signedUrl
          ? `<a href="${escapeHtml(signedUrl)}">Baixar PDF assinado</a><br />`
          : "",
        `<a href="${escapeHtml(evidenceUrl)}">Baixar certificado</a></p>`,
        "<p>Baixe e guarde os arquivos: eles são a sua cópia do registro.</p>",
      ].join("");
      const body = withUserEmailLegalFooter({ htmlBody, textBody }, branding);
      const delivery = await resolvedEmailService.send({
        htmlBody: body.htmlBody,
        subject,
        template: "download_links",
        textBody: body.textBody,
        to: signer.email,
      });

      await recordEmailSent(
        {
          envelopeId: envelope.id,
          messageId: delivery.messageId,
          recipient: signer.email,
          signerId: signer.id,
          template: "download_links",
        },
        database,
      );
    },
  });
}
