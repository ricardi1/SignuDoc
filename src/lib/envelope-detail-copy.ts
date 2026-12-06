import type { EnvelopeDelivery } from "./schemas/envelope.ts";
import { formatReminderInterval } from "./services/reminders.ts";
import type { EnvelopeStatus } from "./types/domain.ts";

/**
 * Explains what happened (or will happen) to copy recipients on the sender's
 * envelope detail page. Copies are only sent once every signer completes the
 * envelope.
 */
export function describeCopyRecipientDelivery(status: EnvelopeStatus): string {
  switch (status) {
    case "completed":
      return "Recebeu o documento finalizado e seu certificado.";
    case "voided":
      return "Nenhuma cópia foi enviada porque este envelope foi cancelado.";
    case "declined":
      return "Nenhuma cópia foi enviada porque este envelope foi recusado.";
    case "draft":
    case "queued":
    case "sent":
      return "Recebe o documento finalizado assim que todos assinarem.";
  }
}

/**
 * Automatic reminder status line on the sender's envelope detail page.
 * Embedded envelopes never receive reminders from SignuDoc.
 */
export function describeAutomaticReminders(input: {
  delivery?: EnvelopeDelivery;
  reminderIntervalDays: number | null;
}): string {
  if (input.delivery === "embedded") {
    return "O SignuDoc não envia lembretes automáticos para envelopes incorporados.";
  }

  return input.reminderIntervalDays === null
    ? "Os lembretes automáticos estão desativados."
    : `Lembretes automáticos: ${formatReminderInterval(input.reminderIntervalDays).toLowerCase()}.`;
}

/** Whether the sender can open and save an automatic reminder schedule. */
export function canEditAutomaticReminders(input: {
  delivery?: EnvelopeDelivery;
  isOwnEnvelope: boolean;
}): boolean {
  return input.isOwnEnvelope && input.delivery !== "embedded";
}

/**
 * Deadline banner text on the sender's envelope detail page while the
 * envelope is out for signature.
 */
export function describeEnvelopeDeadline(input: {
  delivery?: EnvelopeDelivery;
  expired: boolean;
  expiresAtLabel: string | null;
}): string {
  if (input.expired) {
    return input.delivery === "embedded"
      ? `Expirou em ${input.expiresAtLabel}. Ninguém pode assinar até você definir um novo prazo e seu aplicativo solicitar um novo link de assinatura.`
      : `Expirou em ${input.expiresAtLabel}. Ninguém pode assinar até você definir um novo prazo.`;
  }

  return input.expiresAtLabel
    ? `Expira em ${input.expiresAtLabel}.`
    : "Sem prazo. Cada link de assinatura dura sete dias.";
}

/**
 * Recovery explanation inside the Set/Change deadline dialog. Embedded links
 * keep their own short lifetime and never revive after expiry.
 */
export function describeDeadlineDialogNote(input: {
  delivery?: EnvelopeDelivery;
  expired: boolean;
}): string {
  if (input.delivery === "embedded") {
    return input.expired
      ? "O novo prazo conta a partir de agora. Links de assinatura incorporados anteriores continuam expirados, portanto seu aplicativo precisará solicitar um novo link de assinatura."
      : "O novo prazo conta a partir de agora. Links de assinatura incorporados existentes mantêm sua própria expiração; seu aplicativo pode solicitar um novo link de assinatura até o novo prazo.";
  }

  return input.expired
    ? "O novo prazo conta a partir de agora. O link de assinatura já enviado voltará a funcionar."
    : "O novo prazo conta a partir de agora. O link de assinatura já enviado continua funcionando até lá.";
}
