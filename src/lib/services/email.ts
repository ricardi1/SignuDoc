import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { Resend } from "resend";

import { getSettings } from "../settings.ts";
import { type EmailTemplateKind } from "../types/domain.ts";
import {
  getEnv,
  isLocalDeployment,
  readEnv,
  type EnvSource,
} from "../utils/env.ts";
import { getEffectiveWorkspaceSettings } from "../workspace-settings.ts";
import { buildEmailAddresses, type EmailAddresses } from "./email-addresses.ts";
import { CAPTURED_MESSAGE_ID_PREFIX } from "./captured-email.ts";
import {
  EmailRateLimitError,
  formatMicrosoftGraphErrorForUser,
  MicrosoftGraphEmailError,
  MS_GRAPH_ENV_KEYS,
  MS_GRAPH_MAX_ATTACHMENT_BYTES,
  sendViaMicrosoftGraph,
} from "./microsoft-graph-email.ts";
import {
  assertServiceConfig,
  ServiceConfigurationError,
} from "./service-config.ts";

export {
  EmailRateLimitError,
  formatMicrosoftGraphErrorForUser,
  MicrosoftGraphEmailError,
  MS_GRAPH_ENV_KEYS,
  MS_GRAPH_MAX_ATTACHMENT_BYTES,
};

// The addresses mail is sent from and replied to are not needed here: they
// come from RESEND_FROM_EMAIL / MS_GRAPH_DEFAULT_SENDER / SUPPORT_EMAIL or
// company/install settings, and are looked up when a message is sent.
const EMAIL_ENV_KEYS = ["RESEND_API_KEY"] as const;

const DEFAULT_CAPTURE_DIR = ".data/outbox";
const DEFAULT_CAPTURE_SENDER_ADDRESS = "dev@signudoc.localhost";

export type EmailDriver = "capture" | "resend" | "microsoft_graph";
export type EmailProvider = "microsoft_graph" | "resend";

export type EmailAttachment = {
  content: Uint8Array;
  contentType: string;
  filename: string;
};

/**
 * Resend accepts up to 40 MB per message once attachments are base64
 * encoded, which makes them a third larger. Above this the message goes out
 * with links only.
 */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export function fitsAsAttachments(
  attachments: readonly EmailAttachment[],
): boolean {
  return (
    attachments.reduce((total, item) => total + item.content.byteLength, 0) <=
    MAX_ATTACHMENT_BYTES
  );
}

export type TransactionalEmailMessage = {
  /** Not allowed in sendBatch: Resend's batch endpoint takes none. */
  attachments?: EmailAttachment[];
  htmlBody?: string;
  replyTo?: string;
  subject: string;
  template: EmailTemplateKind;
  textBody: string;
  to: string;
};

export type EmailDeliveryResult = {
  accepted: string[];
  messageId?: string;
  rejected: string[];
};

export type EmailSendOptions = {
  idempotencyKey?: string;
};

type CreateEmailServiceOptions = {
  /** When set, sender/reply-to resolve from company (`companies.sender_email` / `reply_to_email`) first. */
  companyId?: string | null;
  env?: EnvSource;
  /** Replaced in tests for Microsoft Graph HTTP calls. */
  fetchImpl?: typeof fetch;
  /** Explicit Reply-To override (takes precedence over company/workspace/global). */
  replyTo?: string | null;
  /** Replaced in tests, where there is no database to read settings from. */
  resolveAddresses?: () => Promise<EmailAddresses>;
  resendClient?: Resend;
  /** Explicit sender email override (takes precedence over company/workspace/global). */
  senderEmail?: string | null;
  /** Replaced in tests, so that they do not really wait. */
  wait?: (milliseconds: number) => Promise<void>;
  /** When set, sender/support addresses resolve from company + workspace_settings first. */
  workspaceId?: string | null;
};

/** How often a message Resend turned away for rate is tried again. */
const RATE_LIMIT_RETRIES = 3;
const DEFAULT_RATE_LIMIT_WAIT_MS = 1_000;
const MAX_RATE_LIMIT_WAIT_MS = 5_000;

type ResendResult = {
  error: { name: string } | null;
  headers: Record<string, string> | null;
};

function rateLimitWaitMs(headers: Record<string, string> | null): number {
  const seconds = Number(headers?.["retry-after"]);

  return Number.isFinite(seconds) && seconds > 0
    ? Math.min(seconds * 1000, MAX_RATE_LIMIT_WAIT_MS)
    : DEFAULT_RATE_LIMIT_WAIT_MS;
}

/**
 * Resend allows a team so many requests a second, across everything that
 * uses its key. A request over that is refused, not queued, so the message
 * would be lost: a signer would never get their copy. It is tried again
 * after the wait Resend names. A used-up daily or monthly quota is also a
 * 429, and is not retried: a second's wait does not bring it back.
 */
async function sendWithinRateLimit<T extends ResendResult>(
  request: () => Promise<T>,
  wait: (milliseconds: number) => Promise<void>,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const result = await request();

    if (
      result.error?.name !== "rate_limit_exceeded" ||
      attempt >= RATE_LIMIT_RETRIES
    ) {
      return result;
    }

    await wait(rateLimitWaitMs(result.headers));
  }
}

function waitFor(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function getResendErrorMessage(error: unknown): string {
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    return (error as { message: string }).message;
  }

  return "Falha ao enviar o e-mail.";
}

function buildResendOptions(options?: EmailSendOptions) {
  return options?.idempotencyKey
    ? {
        idempotencyKey: options.idempotencyKey,
      }
    : undefined;
}

function buildResendPayload(
  message: TransactionalEmailMessage,
  config: EmailAddresses,
) {
  return {
    ...(message.attachments?.length
      ? {
          attachments: message.attachments.map((attachment) => ({
            content: Buffer.from(attachment.content),
            contentType: attachment.contentType,
            filename: attachment.filename,
          })),
        }
      : {}),
    from: config.senderAddress,
    html: message.htmlBody,
    replyTo: message.replyTo ?? config.supportAddress ?? undefined,
    subject: message.subject,
    tags: [
      {
        name: "category",
        value: message.template,
      },
    ],
    text: message.textBody,
    to: [message.to],
  };
}

export interface EmailService {
  send(
    message: TransactionalEmailMessage,
    options?: EmailSendOptions,
  ): Promise<EmailDeliveryResult>;
  sendBatch(
    messages: readonly TransactionalEmailMessage[],
    options?: EmailSendOptions,
  ): Promise<EmailDeliveryResult[]>;
}

/**
 * Resolves the active mail delivery provider controlled by `EMAIL_PROVIDER`:
 * - Explicit `microsoft_graph` or `resend`
 * - When unset: infers `microsoft_graph` if `MS_GRAPH_CLIENT_ID` is present,
 *   otherwise `resend` (preserving existing Resend setups).
 */
export function resolveEmailProvider(
  env: EnvSource = process.env,
): EmailProvider {
  const configured = readEnv(env, "EMAIL_PROVIDER")?.toLowerCase();

  if (configured === "microsoft_graph" || configured === "resend") {
    return configured;
  }

  if (configured) {
    throw new Error(
      `Unknown EMAIL_PROVIDER "${configured}". Use "microsoft_graph" or "resend".`,
    );
  }

  if (readEnv(env, "MS_GRAPH_CLIENT_ID")) {
    return "microsoft_graph";
  }

  if (readEnv(env, "RESEND_API_KEY")) {
    return "resend";
  }

  return "resend";
}

export function resolveEmailDriver(env: EnvSource = process.env): EmailDriver {
  const configuredDriver = env.EMAIL_DRIVER?.trim().toLowerCase();

  if (!configuredDriver) {
    return resolveEmailProvider(env);
  }

  if (
    configuredDriver === "capture" ||
    configuredDriver === "resend" ||
    configuredDriver === "microsoft_graph"
  ) {
    return configuredDriver;
  }

  throw new Error(
    `Unknown EMAIL_DRIVER "${configuredDriver}". Use "microsoft_graph", "resend" or "capture".`,
  );
}

export const CAPTURE_IN_PRODUCTION_ERROR_MESSAGE =
  "EMAIL_DRIVER=capture drops every email and cannot be used in production.";

/**
 * Whether EMAIL_DRIVER=capture may be used in this deployment.
 * Allowed in development, and for a production build that is being run on
 * localhost (which is what the end-to-end test does). Never on Vercel or on
 * a deployed production site, because it drops every email.
 */
export function isCaptureEmailDriverAllowed(
  env: EnvSource = process.env,
): boolean {
  if (readEnv(env, "VERCEL") === "1") {
    return false;
  }

  if (env.NODE_ENV !== "production") {
    return true;
  }

  try {
    return isLocalDeployment(env);
  } catch {
    return false;
  }
}

/**
 * Development and test driver: nothing is sent. Each message is written as a
 * JSON file so a person (or the end-to-end test) can read the links in it.
 */
function createCaptureEmailService(
  env: EnvSource,
  resolveAddresses: () => Promise<EmailAddresses>,
): EmailService {
  if (!isCaptureEmailDriverAllowed(env)) {
    throw new Error(CAPTURE_IN_PRODUCTION_ERROR_MESSAGE);
  }

  // The comment stops Turbopack from tracing the whole project into the
  // server bundle because of a path it cannot analyse.
  const captureDir = path.resolve(
    /*turbopackIgnore: true*/ env.EMAIL_CAPTURE_DIR?.trim() ||
      DEFAULT_CAPTURE_DIR,
  );

  async function capture(
    message: TransactionalEmailMessage,
  ): Promise<EmailDeliveryResult> {
    const config = await resolveAddresses();
    const messageId = `${CAPTURED_MESSAGE_ID_PREFIX}${randomUUID()}`;
    const filePath = path.join(
      /*turbopackIgnore: true*/ captureDir,
      `${String(Date.now())}-${messageId}.json`,
    );

    const temporaryPath = `${filePath}.tmp`;

    // Written under a temporary name and renamed, so anything watching the
    // outbox never reads a half-written file.
    await mkdir(captureDir, { recursive: true });
    await writeFile(
      temporaryPath,
      JSON.stringify(
        {
          ...buildResendPayload({ ...message, attachments: undefined }, config),
          // The files themselves are not written out; their names, sizes
          // and fingerprints are enough to check what would have been sent.
          attachments: message.attachments?.map((attachment) => ({
            bytes: attachment.content.byteLength,
            contentType: attachment.contentType,
            filename: attachment.filename,
            sha256: createHash("sha256")
              .update(attachment.content)
              .digest("hex"),
          })),
          capturedAt: new Date().toISOString(),
          messageId,
          template: message.template,
        },
        null,
        2,
      ),
    );
    await rename(temporaryPath, filePath);
    console.info(
      `[email:capture] ${message.template} to ${message.to} -> ${filePath}`,
    );

    return {
      accepted: [message.to],
      messageId,
      rejected: [],
    };
  }

  return {
    send: (message) => capture(message),
    async sendBatch(messages) {
      const results: EmailDeliveryResult[] = [];

      for (const message of messages) {
        results.push(await capture(message));
      }

      return results;
    },
  };
}

/** The addresses this install (or company/workspace) sends from, as configured right now. */
export async function resolveEmailAddresses(
  env: EnvSource = process.env,
  workspaceId?: string | null,
  companyId?: string | null,
  overrides?: {
    replyTo?: string | null;
    senderEmail?: string | null;
  },
): Promise<EmailAddresses> {
  const defaultGraphSender = readEnv(env, "MS_GRAPH_DEFAULT_SENDER") ?? null;

  let settings: {
    hosted: boolean;
    organizationName: string | null;
    senderAddress: string | null;
    supportAddress: string | null;
  };

  if (workspaceId) {
    const effective = await getEffectiveWorkspaceSettings(
      workspaceId,
      undefined,
      env,
    );
    const explicitCompany = companyId
      ? await import("../companies.ts")
          .then((m) => m.getCompanyById(companyId))
          .catch(() => null)
      : null;

    settings = {
      hosted: effective.globalSettings.hosted,
      organizationName:
        explicitCompany?.senderName?.trim() ||
        explicitCompany?.name?.trim() ||
        effective.organizationName,
      senderAddress:
        overrides?.senderEmail?.trim() ||
        explicitCompany?.senderEmail?.trim() ||
        effective.senderAddress ||
        defaultGraphSender,
      supportAddress:
        overrides?.replyTo?.trim() ||
        explicitCompany?.replyToEmail?.trim() ||
        effective.supportAddress,
    };
  } else if (companyId) {
    const [globalSettings, company] = await Promise.all([
      getSettings(env),
      import("../companies.ts")
        .then((m) => m.getCompanyById(companyId))
        .catch(() => null),
    ]);

    settings = {
      hosted: globalSettings.hosted,
      organizationName:
        company?.senderName?.trim() ||
        company?.name?.trim() ||
        globalSettings.organizationName,
      senderAddress:
        overrides?.senderEmail?.trim() ||
        company?.senderEmail?.trim() ||
        globalSettings.senderAddress ||
        defaultGraphSender,
      supportAddress:
        overrides?.replyTo?.trim() ||
        company?.replyToEmail?.trim() ||
        globalSettings.supportAddress,
    };
  } else {
    const globalSettings = await getSettings(env);
    settings = {
      hosted: globalSettings.hosted,
      organizationName: globalSettings.organizationName,
      senderAddress:
        overrides?.senderEmail?.trim() ||
        globalSettings.senderAddress ||
        defaultGraphSender,
      supportAddress:
        overrides?.replyTo?.trim() || globalSettings.supportAddress,
    };
  }

  const driver = resolveEmailDriver(env);
  if (driver === "capture" && isCaptureEmailDriverAllowed(env)) {
    return buildEmailAddresses(settings, DEFAULT_CAPTURE_SENDER_ADDRESS);
  }

  return buildEmailAddresses(
    settings,
    defaultGraphSender ?? undefined,
  );
}

/** What a sender is told when an action needs email and none is connected. */
export const EMAIL_NOT_CONNECTED_MESSAGE =
  "O e-mail ainda não está configurado, portanto não é possível enviar e-mails aos signatários. Um administrador pode concluir a configuração de e-mail em Configurações, Organização.";

/**
 * Whether an error is createEmailService's refusal for a missing provider
 * key: a known setup state, not a server failure (issue #53).
 */
export function isEmailNotConnectedError(error: unknown): boolean {
  return (
    error instanceof ServiceConfigurationError &&
    error.message.startsWith("email service ")
  );
}

/**
 * Whether this install has an email provider to send with. Without one,
 * a flow that would tell someone to check their inbox says that email is
 * not set up instead (issue #95).
 */
export function canSendEmail(env: EnvSource = process.env): boolean {
  try {
    createEmailService({ env });
    return true;
  } catch {
    // No provider key, or a driver this deployment cannot use: either way
    // nothing would be sent.
    return false;
  }
}

/**
 * An email service that is only built when a message is first sent. A flow
 * that sends email as a side effect after saving its own work (a signer
 * finishing or declining) uses it, so a missing provider key fails the
 * send, which that flow already logs and survives, instead of the whole
 * request (issue #96).
 */
export function createLazyEmailService(
  create: () => EmailService = () => createEmailService(),
): EmailService {
  let service: EmailService | undefined;
  const resolve = () => (service ??= create());

  return {
    send: async (message, options) => resolve().send(message, options),
    sendBatch: async (messages, options) =>
      resolve().sendBatch(messages, options),
  };
}

export function createEmailService({
  companyId,
  env = process.env,
  fetchImpl,
  replyTo,
  resolveAddresses,
  resendClient,
  senderEmail,
  wait = waitFor,
  workspaceId,
}: CreateEmailServiceOptions = {}): EmailService {
  const resolvedAddressLookup =
    resolveAddresses ??
    (() =>
      resolveEmailAddresses(env, workspaceId, companyId, {
        replyTo,
        senderEmail,
      }));
  const driver = !resendClient ? resolveEmailDriver(env) : "resend";

  if (driver === "capture") {
    return createCaptureEmailService(env, resolvedAddressLookup);
  }

  if (driver === "microsoft_graph") {
    assertServiceConfig("email", MS_GRAPH_ENV_KEYS, env);

    return {
      async send(message) {
        const config = await resolvedAddressLookup();
        return sendViaMicrosoftGraph({
          config,
          env,
          fetchImpl,
          message,
        });
      },

      // Exchange Online limits concurrent requests (4/app) and 30 msg/min per
      // mailbox, so batch sends run sequentially one message at a time.
      async sendBatch(messages) {
        if (messages.length === 0) {
          return [];
        }

        const config = await resolvedAddressLookup();
        const results: EmailDeliveryResult[] = [];
        for (const message of messages) {
          results.push(
            await sendViaMicrosoftGraph({
              config,
              env,
              fetchImpl,
              message,
            }),
          );
        }
        return results;
      },
    };
  }

  if (!resendClient) {
    assertServiceConfig("email", EMAIL_ENV_KEYS, env);
  }

  const client = resendClient ?? new Resend(getEnv(env).email.apiKey!);

  return {
    async send(message, options) {
      const config = await resolvedAddressLookup();
      const { data, error } = await sendWithinRateLimit(
        () =>
          client.emails.send(
            buildResendPayload(message, config),
            buildResendOptions(options),
          ),
        wait,
      );

      if (error) {
        throw new Error(getResendErrorMessage(error));
      }

      return {
        accepted: [message.to],
        messageId: data?.id,
        rejected: [],
      };
    },

    async sendBatch(messages, options) {
      if (messages.length === 0) {
        return [];
      }

      if (messages.some((message) => message.attachments?.length)) {
        throw new Error("Mensagens com anexos devem ser enviadas uma por vez.");
      }

      const config = await resolvedAddressLookup();
      const { data, error } = await sendWithinRateLimit(
        () =>
          client.batch.send(
            messages.map((message) => buildResendPayload(message, config)),
            buildResendOptions(options),
          ),
        wait,
      );

      if (error) {
        throw new Error(getResendErrorMessage(error));
      }

      return messages.map((message, index) => ({
        accepted: [message.to],
        messageId: data?.data[index]?.id,
        rejected: [],
      }));
    },
  };
}
