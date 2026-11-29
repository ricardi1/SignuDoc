import { type Branding } from "../branding.ts";
import { formatDeadline } from "../envelope-deadline.ts";
import { escapeHtml } from "../utils/html.ts";
import { withUserEmailLegalFooter } from "./email-legal-footer.ts";
import { type TransactionalEmailMessage } from "./email.ts";

type SigningInvitationEmailInput = {
  branding: Branding;
  envelopeTitle: string;
  /** The envelope's deadline, when it has one. */
  expiresAt?: number | null;
  /** An approver is asked to approve, not to sign. A signer by default. */
  role?: "approver" | "signer" | "witness";
  senderName: string;
  signerEmail: string;
  signerName: string;
  signingUrl: string;
};

/** "This request expires on …", or nothing for an envelope with no deadline. */
export function buildDeadlineLine(
  expiresAt: number | null | undefined,
): string | null {
  return typeof expiresAt === "number"
    ? `Esta solicitação expira em ${formatDeadline(expiresAt)}.`
    : null;
}

/** What the person is asked to do, in the invitation and the reminders. */
export function describeRequestedAction(
  role: "approver" | "signer" | "witness" = "signer",
) {
  return role === "approver"
    ? {
        accountLine: "aprovar",
        linkText: "Revisar e aprovar ou rejeitar o documento",
        noun: "aprovação",
        verb: "aprovar",
      }
    : role === "witness"
      ? {
          accountLine: "assinar como testemunha",
          linkText: "Revisar e assinar o documento como testemunha",
          noun: "assinatura como testemunha",
          verb: "assinar como testemunha",
        }
      : {
          accountLine: "assinar",
          linkText: "Revisar e assinar o documento",
          noun: "assinatura",
          verb: "assinar",
        };
}

export function buildSigningInvitationEmail(
  input: SigningInvitationEmailInput,
): TransactionalEmailMessage {
  const { productName } = input.branding;
  const action = describeRequestedAction(input.role);
  const subject = `${input.senderName} solicitou sua ${action.noun} em "${input.envelopeTitle}"`;
  const deadlineLine = buildDeadlineLine(input.expiresAt);
  const textBody = [
    `Olá, ${input.signerName},`,
    "",
    `${input.senderName} enviou "${input.envelopeTitle}" para você através do ${productName}.`,
    "",
    `${action.linkText} aqui:`,
    input.signingUrl,
    ...(deadlineLine ? ["", deadlineLine] : []),
    "",
    `Você não precisa de uma conta no ${productName} para ${action.accountLine}.`,
    "Se você receber um convite ou link de lembrete mais recente, use o mais recente.",
  ].join("\n");
  const htmlBody = [
    `<p>Olá, ${escapeHtml(input.signerName)},</p>`,
    `<p>${escapeHtml(input.senderName)} enviou &ldquo;${escapeHtml(input.envelopeTitle)}&rdquo; para você através do ${escapeHtml(productName)}.</p>`,
    `<p><a href="${escapeHtml(input.signingUrl)}">${escapeHtml(action.linkText)}</a></p>`,
    deadlineLine ? `<p>${escapeHtml(deadlineLine)}</p>` : "",
    `<p>Você não precisa de uma conta no ${escapeHtml(productName)} para ${action.accountLine}.</p>`,
    "<p>Se você receber um convite ou link de lembrete mais recente, use o mais recente.</p>",
  ].join("");
  const legalFooter = withUserEmailLegalFooter(
    {
      htmlBody,
      textBody,
    },
    input.branding,
  );

  return {
    htmlBody: legalFooter.htmlBody,
    subject,
    template: "signing_invitation",
    textBody: legalFooter.textBody,
    to: input.signerEmail,
  };
}
