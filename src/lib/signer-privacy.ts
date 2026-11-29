import { buildPublicSupportLink, type PublicSupportLink } from "./legal.ts";
import {
  hasBlobCredentials,
  resolveStorageDriver,
  type StorageDriver,
} from "./services/storage/driver.ts";
import type { ResolvedSettings } from "./settings.ts";
import { isHostedMode, readEnv, type EnvSource } from "./utils/env.ts";

// Built-in GDPR Article 13 notice for signers on a non-hosted install when
// the organization has not linked its own privacy policy. The processor copy
// follows the instance's actual hosting and file storage instead of assuming
// every install runs on Vercel and Vercel Blob.

const DEFAULT_ORGANIZATION_SUBJECT = "A organização que opera este site";
const DEFAULT_ORGANIZATION_OBJECT = "a organização que opera este site";

const EEA_TRANSFER_CLAUSE =
  "quando informações saem do Espaço Econômico Europeu, elas são protegidas pelo EU-US Data Privacy Framework ou por cláusulas contratuais padrão.";

export type SignerPrivacyHosting = "self-hosted" | "vercel";

export type SignerPrivacyDeployment = {
  hosting: SignerPrivacyHosting;
  storage: StorageDriver;
};

export type SignerPrivacySettings = Pick<
  ResolvedSettings,
  | "hosted"
  | "organizationName"
  | "privacyUrl"
  | "retentionDays"
  | "supportAddress"
>;

export type SignerPrivacyNotice = {
  contact: PublicSupportLink | null;
  deployment: SignerPrivacyDeployment;
  description: string;
  organizationObject: string;
  organizationSubject: string;
  processors: string;
  retention: string;
  rights: string;
};

export type SignerPrivacyPageResolution =
  | { destination: string; kind: "redirect" }
  | { kind: "notice"; notice: SignerPrivacyNotice };

function resolveStorageForNotice(
  env: EnvSource,
  onVercel: boolean,
): StorageDriver {
  try {
    return resolveStorageDriver(env);
  } catch {
    // An unrecognized STORAGE_DRIVER should not stop the privacy notice from
    // rendering; fall back to the same detection rule as driver.ts.
    return hasBlobCredentials(env) || onVercel ? "blob" : "local";
  }
}

/** How this deployment hosts the app and stores uploaded documents. */
export function resolveSignerPrivacyDeployment(
  env: EnvSource = process.env,
): SignerPrivacyDeployment {
  const onVercel = readEnv(env, "VERCEL") === "1";

  return {
    hosting: onVercel ? "vercel" : "self-hosted",
    storage: resolveStorageForNotice(env, onVercel),
  };
}

/**
 * The "Who else handles it" paragraph for the built-in signer privacy notice,
 * naming Vercel and Vercel Blob only when this deployment actually uses them.
 */
export function buildSignerPrivacyProcessorsText(
  organizationName: string | null | undefined,
  deployment: SignerPrivacyDeployment,
): string {
  const namedOrganization = organizationName?.trim() || null;
  const organizationObject = namedOrganization ?? DEFAULT_ORGANIZATION_OBJECT;
  const intro =
    "As demais partes do documento visualizam seu nome, e-mail e assinatura.";

  if (deployment.hosting === "vercel") {
    const storagePhrase =
      deployment.storage === "blob"
        ? "armazenamento de arquivos (Vercel Blob)"
        : "o armazenamento de arquivos configurado pelo site";

    return `${intro} Os serviços que operam este site processam esses dados para ${organizationObject}: o provedor de hospedagem (Vercel), o provedor de banco de dados (como o Neon), ${storagePhrase} e o provedor de e-mail (Resend). Alguns estão sediados nos Estados Unidos; ${EEA_TRANSFER_CLAUSE}`;
  }

  const hostClause = namedOrganization
    ? `${namedOrganization} hospeda este site`
    : `${DEFAULT_ORGANIZATION_SUBJECT} o hospeda`;
  const processorTarget = namedOrganization ?? "ela";

  if (deployment.storage === "blob") {
    return `${intro} ${hostClause} juntamente com seu banco de dados. Qualquer provedor de hospedagem ou banco de dados utilizado, o armazenamento de arquivos (Vercel Blob) e o provedor de e-mail (Resend) processam suas informações para ${processorTarget}. Alguns estão sediados nos Estados Unidos; ${EEA_TRANSFER_CLAUSE}`;
  }

  return `${intro} ${hostClause} e armazena documentos em seu próprio armazenamento juntamente com seu banco de dados. Qualquer provedor de hospedagem ou banco de dados utilizado, e o provedor de e-mail (Resend) quando e-mails são enviados, processam suas informações para ${processorTarget}. Quando algum desses serviços está sediado nos Estados Unidos e ${EEA_TRANSFER_CLAUSE.slice("quando ".length)}`;
}

/** Builds the text and links for the built-in signer privacy notice. */
export function buildSignerPrivacyNotice(
  settings: Pick<
    SignerPrivacySettings,
    "organizationName" | "retentionDays" | "supportAddress"
  >,
  env: EnvSource = process.env,
): SignerPrivacyNotice {
  const namedOrganization = settings.organizationName?.trim() || null;
  const organizationSubject = namedOrganization ?? DEFAULT_ORGANIZATION_SUBJECT;
  const organizationObject = namedOrganization ?? DEFAULT_ORGANIZATION_OBJECT;
  const deployment = resolveSignerPrivacyDeployment(env);
  const retention = settings.retentionDays
    ? `Documentos finalizados e suas trilhas de auditoria são excluídos ${String(settings.retentionDays)} dias após a conclusão.`
    : "Documentos finalizados e suas trilhas de auditoria são mantidos até que a organização os exclua, pois servem como evidência de um acordo e muitos precisam ser preservados por anos por exigência legal.";

  return {
    contact: buildPublicSupportLink(settings.supportAddress),
    deployment,
    description: `${organizationSubject} usa este site para enviar documentos para assinatura eletrônica. Este aviso explica o que é coletado sobre você ao assinar, por que é coletado e o que você pode fazer a respeito.`,
    organizationObject,
    organizationSubject,
    processors: buildSignerPrivacyProcessorsText(namedOrganization, deployment),
    retention,
    rights: `Você pode solicitar a ${organizationObject} uma cópia de suas informações, a correção delas, a restrição ou oposição ao seu uso, ou a sua exclusão. Um registro assinado pode ser mantido apesar de um pedido de exclusão enquanto for necessário como prova ou por lei (GDPR Artigo 17(3)). Você também pode registrar uma reclamação junto à autoridade de proteção de dados onde mora ou trabalha.`,
  };
}

/**
 * Resolves `/signer-privacy`: hosted installs use `/privacy`, organizations
 * with a published policy redirect there, and everyone else gets the built-in
 * notice tailored to this deployment.
 */
export function resolveSignerPrivacyPage(
  settings: SignerPrivacySettings,
  env: EnvSource = process.env,
): SignerPrivacyPageResolution {
  if (isHostedMode(env) || settings.hosted) {
    return { destination: "/privacy", kind: "redirect" };
  }

  const customPrivacyUrl = settings.privacyUrl?.trim();

  if (customPrivacyUrl) {
    return { destination: customPrivacyUrl, kind: "redirect" };
  }

  return {
    kind: "notice",
    notice: buildSignerPrivacyNotice(settings, env),
  };
}
