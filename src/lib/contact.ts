import { formatBrazilDateTime } from "./format-date.ts";
import { contactFormSchema, type ContactFormInput } from "./schemas/contact.ts";
import { resolvePublicSupportAddress } from "./public-contact.ts";
import { createEmailService } from "./services/email.ts";
import { ServiceConfigurationError } from "./services/service-config.ts";
import { type EnvSource } from "./utils/env.ts";
import { escapeHtml } from "./utils/html.ts";

type ContactFieldName = "email" | "message" | "name";

type SubmitPublicContactMessageOptions = {
  env?: EnvSource;
};

type SubmitPublicContactMessageResult = {
  ignored: boolean;
  messageId?: string;
};

export class ContactSubmissionError extends Error {
  readonly fieldErrors: Partial<Record<ContactFieldName, string>>;
  readonly statusCode: number;

  constructor(
    message: string,
    statusCode: number,
    fieldErrors: Partial<Record<ContactFieldName, string>> = {},
  ) {
    super(message);
    this.name = "ContactSubmissionError";
    this.fieldErrors = fieldErrors;
    this.statusCode = statusCode;
  }
}

function formatSubmittedAt(date = new Date()): string {
  return formatBrazilDateTime(date);
}

function isEmailServiceConfigurationError(error: unknown): boolean {
  if (error instanceof ServiceConfigurationError) {
    return true;
  }

  if (!(error instanceof Error)) {
    return false;
  }

  const normalizedMessage = error.message.trim().toLowerCase();

  return (
    normalizedMessage.includes("api key is invalid") ||
    normalizedMessage.includes("invalid api key") ||
    normalizedMessage.includes("missing api key") ||
    normalizedMessage.includes("restricted api key") ||
    normalizedMessage.includes("invalid from address")
  );
}

function buildContactValidationError(input: unknown): ContactFormInput {
  const parsedInput = contactFormSchema.safeParse(input);

  if (parsedInput.success) {
    return parsedInput.data;
  }

  const fieldErrors: Partial<Record<ContactFieldName, string>> = {};

  for (const issue of parsedInput.error.issues) {
    const field = issue.path[0];

    if (field === "name") {
      fieldErrors.name = "Informe seu nome";
    }

    if (field === "email") {
      fieldErrors.email = "Informe um endereço de e-mail válido";
    }

    if (field === "message") {
      fieldErrors.message =
        issue.code === "too_big"
          ? "A mensagem deve ter no máximo 5000 caracteres"
          : "Escreva uma mensagem";
    }
  }

  throw new ContactSubmissionError(
    "Revise os campos destacados.",
    400,
    fieldErrors,
  );
}

export async function submitPublicContactMessage(
  input: unknown,
  { env = process.env }: SubmitPublicContactMessageOptions = {},
): Promise<SubmitPublicContactMessageResult> {
  const parsedInput = buildContactValidationError(input);

  if (parsedInput.company) {
    return {
      ignored: true,
    };
  }

  const submittedAt = formatSubmittedAt();
  const escapedMessageHtml = escapeHtml(parsedInput.message).replaceAll(
    "\n",
    "<br />",
  );

  try {
    const supportAddress = await resolvePublicSupportAddress(env);
    const emailService = createEmailService({ env });
    const deliveryResult = await emailService.send({
      htmlBody: [
        "<p>Uma nova solicitação de contato público foi enviada através do SignuDoc.</p>",
        `<p><strong>Nome:</strong> ${escapeHtml(parsedInput.name)}<br /><strong>E-mail:</strong> ${escapeHtml(parsedInput.email)}<br /><strong>Enviado em:</strong> ${escapeHtml(submittedAt)}</p>`,
        `<p><strong>Mensagem:</strong><br />${escapedMessageHtml}</p>`,
      ].join(""),
      replyTo: parsedInput.email,
      subject: `[Contato] ${parsedInput.name}`,
      template: "contact_form",
      textBody: [
        "Uma nova solicitação de contato público foi enviada através do SignuDoc.",
        "",
        `Nome: ${parsedInput.name}`,
        `E-mail: ${parsedInput.email}`,
        `Enviado em: ${submittedAt}`,
        "",
        "Mensagem:",
        parsedInput.message,
      ].join("\n"),
      to: supportAddress,
    });

    return {
      ignored: false,
      messageId: deliveryResult.messageId,
    };
  } catch (error) {
    if (isEmailServiceConfigurationError(error)) {
      throw new ContactSubmissionError(
        "O formulário de contato está temporariamente indisponível.",
        503,
      );
    }

    throw error;
  }
}
