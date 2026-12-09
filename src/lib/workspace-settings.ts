import { createHash } from "node:crypto";
import { z } from "zod";

import { normalizeBrandColor } from "./brand-color.ts";
import {
  BrandLogoError,
  checkLogoUpload,
  type BrandLogo,
} from "./brand-logo.ts";
import {
  BRAND_LOGO_PATH,
  buildBranding,
  buildBrandLogoPath,
  SIGNUDOC_NAME,
  type Branding,
  type LogoContentType,
} from "./branding.ts";
import { getDb, queryOne, type DbExecutor } from "./db/connection.ts";
import { standardDisclosureTemplate } from "./electronic-records-disclosure.ts";
import { logRouteError } from "./security/logging.ts";
import {
  decryptPrivateKey,
  encryptPrivateKey,
  secretKeyFor,
} from "./services/seal-identity.ts";
import {
  isMissingSchemaError,
  readStoredSettings,
  resolveSettings,
  type ResolvedSettings,
} from "./settings.ts";
import { readEnv, type EnvSource } from "./utils/env.ts";
import { parseWebhookUrl, WebhookUrlError } from "./webhooks/safe-post.ts";
import { canUserManageWorkspace, WorkspaceError } from "./workspaces.ts";

const EVOLUTION_KEY_CONTEXT = "signudoc/workspace-evolution-key/v1";

export type WorkspaceEvolutionConfig = {
  apiKey: string;
  apiUrl: string;
  instanceName: string;
};

type WorkspaceSettingsRow = {
  brand_color: string | null;
  consent_disclosure: string | null;
  evolution_api_key_enc: string | null;
  evolution_api_url: string | null;
  evolution_instance_name: string | null;
  logo_content_type: LogoContentType | null;
  logo_data: Buffer | null;
  logo_hash: string | null;
  logo_key: string | null;
  organization_name: string | null;
  privacy_url: string | null;
  sender_address: string | null;
  support_address: string | null;
  terms_url: string | null;
  updated_at: string | Date | null;
  workspace_id: string;
};

export type EffectiveWorkspaceSettings = {
  brandColor: string | null;
  branding: Branding;
  consentDisclosure: string | null;
  defaultConsentDisclosure: string;
  evolution: WorkspaceEvolutionConfig | null;
  globalSettings: ResolvedSettings;
  logoHash: string | null;
  logoUrl: string | null;
  organizationName: string | null;
  privacyUrl: string | null;
  productName: string;
  senderAddress: string | null;
  supportAddress: string | null;
  termsUrl: string | null;
  workspaceId: string | null;
};

export type WorkspaceSettingsView = {
  brandColor: string;
  consentDisclosure: string;
  defaultConsentDisclosure: string;
  evolutionApiUrl: string;
  evolutionInstanceName: string;
  globalDefaults: {
    brandColor: string;
    consentDisclosure: string;
    evolutionApiUrl: string;
    evolutionInstanceName: string;
    hasEvolutionApiKey: boolean;
    logoUrl: string | null;
    organizationName: string;
    privacyUrl: string;
    senderAddress: string;
    supportAddress: string;
    termsUrl: string;
  };
  hasEvolutionApiKey: boolean;
  logoUrl: string | null;
  organizationName: string;
  privacyUrl: string;
  senderAddress: string;
  supportAddress: string;
  termsUrl: string;
  workspaceId: string;
};

export function buildWorkspaceBrandLogoPath(
  workspaceId: string,
  version: string,
): string {
  return `${BRAND_LOGO_PATH}?workspaceId=${encodeURIComponent(workspaceId)}&v=${encodeURIComponent(version)}`;
}

function nonEmpty(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function sealEvolutionApiKey(
  value: string,
  env: EnvSource = process.env,
): string {
  return encryptPrivateKey(value, secretKeyFor(EVOLUTION_KEY_CONTEXT, env));
}

function openEvolutionApiKey(
  encrypted: string | null | undefined,
  env: EnvSource = process.env,
): string | null {
  if (!encrypted) {
    return null;
  }

  try {
    return decryptPrivateKey(
      encrypted,
      secretKeyFor(EVOLUTION_KEY_CONTEXT, env),
    );
  } catch (error) {
    logRouteError(error, {
      category: "workspace_settings",
      message: "Failed to decrypt workspace integration secret.",
    });
    return null;
  }
}

async function readWorkspaceSettingsRow(
  workspaceId: string,
  database: DbExecutor,
): Promise<WorkspaceSettingsRow | null> {
  try {
    return await queryOne<WorkspaceSettingsRow>(
      database,
      `
        SELECT
          workspace_id,
          organization_name,
          logo_key,
          logo_hash,
          logo_content_type,
          brand_color,
          sender_address,
          support_address,
          terms_url,
          privacy_url,
          consent_disclosure,
          evolution_instance_name,
          evolution_api_url,
          evolution_api_key_enc,
          updated_at
        FROM public.workspace_settings
        WHERE workspace_id = $1
        LIMIT 1
      `,
      [workspaceId],
    );
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return null;
    }

    throw error;
  }
}

export async function resolveEnvelopeWorkspaceId(
  envelopeId: string,
  database: DbExecutor = getDb(),
): Promise<string | null> {
  const row = await queryOne<{ workspaceId: string | null }>(
    database,
    `SELECT workspace_id AS "workspaceId" FROM envelopes WHERE id = $1 LIMIT 1`,
    [envelopeId],
  );

  return row?.workspaceId ?? null;
}

export async function getEffectiveWorkspaceSettingsForEnvelope(
  envelopeId: string,
  database: DbExecutor = getDb(),
  env: EnvSource = process.env,
): Promise<EffectiveWorkspaceSettings> {
  const workspaceId = await resolveEnvelopeWorkspaceId(envelopeId, database);
  return getEffectiveWorkspaceSettings(workspaceId, database, env);
}

/**
 * Resolves effective settings for a workspace following precedence:
 *   workspace_settings (non-empty) -> app_settings -> environment variables.
 */
export async function getEffectiveWorkspaceSettings(
  workspaceId: string | null | undefined,
  database: DbExecutor = getDb(),
  env: EnvSource = process.env,
): Promise<EffectiveWorkspaceSettings> {
  const [storedGlobal, wsRow, company] = await Promise.all([
    readStoredSettings(database),
    workspaceId ? readWorkspaceSettingsRow(workspaceId, database) : null,
    workspaceId
      ? import("./companies.ts").then((m) =>
          m.getCompanyForWorkspace(workspaceId, database),
        )
      : null,
  ]);
  const globalSettings = resolveSettings(storedGlobal, env);
  const globalBranding = buildBranding(globalSettings);

  const organizationName =
    nonEmpty(wsRow?.organization_name) ??
    nonEmpty(company?.senderName) ??
    nonEmpty(company?.name) ??
    nonEmpty(globalSettings.organizationName);
  const brandColor = normalizeBrandColor(
    nonEmpty(wsRow?.brand_color) ?? globalSettings.brandColor,
  );
  const logoHash = nonEmpty(wsRow?.logo_hash) ?? globalSettings.logoVersion;
  const logoUrl =
    workspaceId && nonEmpty(wsRow?.logo_hash)
      ? buildWorkspaceBrandLogoPath(workspaceId, wsRow!.logo_hash!)
      : nonEmpty(company?.logoUrl) ??
        (globalSettings.logoVersion
          ? buildBrandLogoPath(globalSettings.logoVersion)
          : null);
  const senderAddress =
    nonEmpty(company?.senderEmail) ??
    nonEmpty(wsRow?.sender_address) ??
    nonEmpty(globalSettings.senderAddress) ??
    nonEmpty(readEnv(env, "MS_GRAPH_DEFAULT_SENDER"));
  const supportAddress =
    nonEmpty(company?.replyToEmail) ??
    nonEmpty(wsRow?.support_address) ??
    nonEmpty(globalSettings.supportAddress);
  const termsUrl =
    nonEmpty(wsRow?.terms_url) ?? nonEmpty(globalSettings.termsUrl);
  const privacyUrl =
    nonEmpty(wsRow?.privacy_url) ?? nonEmpty(globalSettings.privacyUrl);
  const consentDisclosure =
    nonEmpty(wsRow?.consent_disclosure) ??
    nonEmpty(globalSettings.consentDisclosure);

  const productName = globalSettings.hosted
    ? globalBranding.productName
    : (organizationName ?? SIGNUDOC_NAME);

  const branding: Branding = globalSettings.hosted
    ? {
        ...globalBranding,
        supportAddress,
      }
    : {
        ...globalBranding,
        brandColor,
        logoUrl,
        organizationName,
        privacyUrl,
        productName,
        supportAddress,
        termsUrl,
      };

  const envEvoUrl = readEnv(env, "EVOLUTION_API_URL")?.replace(/\/+$/, "");
  const envEvoKey = readEnv(env, "EVOLUTION_API_KEY");
  const envEvoInstance = readEnv(env, "EVOLUTION_INSTANCE_NAME");

  const resolvedEvoUrl = (
    nonEmpty(wsRow?.evolution_api_url) ?? envEvoUrl
  )?.replace(/\/+$/, "");
  const resolvedEvoInstance =
    nonEmpty(wsRow?.evolution_instance_name) ?? envEvoInstance ?? null;
  const resolvedEvoKey =
    openEvolutionApiKey(wsRow?.evolution_api_key_enc, env) ?? envEvoKey ?? null;

  const evolution =
    resolvedEvoUrl && resolvedEvoKey && resolvedEvoInstance
      ? {
          apiKey: resolvedEvoKey,
          apiUrl: resolvedEvoUrl,
          instanceName: resolvedEvoInstance,
        }
      : null;

  return {
    brandColor,
    branding,
    consentDisclosure,
    defaultConsentDisclosure: standardDisclosureTemplate(),
    evolution,
    globalSettings,
    logoHash,
    logoUrl,
    organizationName,
    privacyUrl,
    productName,
    senderAddress,
    supportAddress,
    termsUrl,
    workspaceId: workspaceId ?? null,
  };
}

const optionalUrlSchema = z
  .string()
  .trim()
  .max(500, "A URL pode ter no máximo 500 caracteres.")
  .refine(
    (value) =>
      value === "" ||
      value.startsWith("https://") ||
      value.startsWith("http://"),
    "Informe uma URL iniciando com https:// ou http://.",
  );

const optionalEmailSchema = z
  .string()
  .trim()
  .max(254, "O e-mail é longo demais.")
  .refine(
    (value) => value === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
    "Informe um endereço de e-mail válido.",
  );

const optionalBrandColorSchema = z
  .string()
  .trim()
  .refine(
    (value) => value === "" || normalizeBrandColor(value) !== null,
    "Informe uma cor hexadecimal válida (ex.: #1d4ed8).",
  );

export const updateWorkspaceSettingsSchema = z.object({
  brandColor: optionalBrandColorSchema.optional(),
  clearEvolutionApiKey: z.boolean().optional(),
  consentDisclosure: z
    .string()
    .max(6000, "O texto de consentimento pode ter no máximo 6.000 caracteres.")
    .optional(),
  evolutionApiKey: z.string().trim().max(512).optional(),
  evolutionApiUrl: optionalUrlSchema.optional(),
  evolutionInstanceName: z.string().trim().max(120).optional(),
  organizationName: z
    .string()
    .trim()
    .max(120, "O nome da empresa pode ter no máximo 120 caracteres.")
    .optional(),
  privacyUrl: optionalUrlSchema.optional(),
  senderAddress: optionalEmailSchema.optional(),
  supportAddress: optionalEmailSchema.optional(),
  termsUrl: optionalUrlSchema.optional(),
});

export async function getWorkspaceSettingsView(
  actorUserId: string,
  workspaceId: string,
  database: DbExecutor = getDb(),
  env: EnvSource = process.env,
): Promise<WorkspaceSettingsView> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para gerenciar as configurações deste departamento.",
      403,
    );
  }

  const [storedGlobal, wsRow] = await Promise.all([
    readStoredSettings(database),
    readWorkspaceSettingsRow(workspaceId, database),
  ]);
  const globalSettings = resolveSettings(storedGlobal, env);

  return {
    brandColor: wsRow?.brand_color ?? "",
    consentDisclosure: wsRow?.consent_disclosure ?? "",
    defaultConsentDisclosure: standardDisclosureTemplate(),
    evolutionApiUrl: wsRow?.evolution_api_url ?? "",
    evolutionInstanceName: wsRow?.evolution_instance_name ?? "",
    globalDefaults: {
      brandColor: globalSettings.brandColor ?? "",
      consentDisclosure: globalSettings.consentDisclosure ?? "",
      evolutionApiUrl: readEnv(env, "EVOLUTION_API_URL") ?? "",
      evolutionInstanceName: readEnv(env, "EVOLUTION_INSTANCE_NAME") ?? "",
      hasEvolutionApiKey: Boolean(readEnv(env, "EVOLUTION_API_KEY")),
      logoUrl: globalSettings.logoVersion
        ? buildBrandLogoPath(globalSettings.logoVersion)
        : null,
      organizationName: globalSettings.organizationName ?? SIGNUDOC_NAME,
      privacyUrl: globalSettings.privacyUrl ?? "",
      senderAddress: globalSettings.senderAddress ?? "",
      supportAddress: globalSettings.supportAddress ?? "",
      termsUrl: globalSettings.termsUrl ?? "",
    },
    hasEvolutionApiKey: Boolean(wsRow?.evolution_api_key_enc),
    logoUrl: wsRow?.logo_hash
      ? buildWorkspaceBrandLogoPath(workspaceId, wsRow.logo_hash)
      : null,
    organizationName: wsRow?.organization_name ?? "",
    privacyUrl: wsRow?.privacy_url ?? "",
    senderAddress: wsRow?.sender_address ?? "",
    supportAddress: wsRow?.support_address ?? "",
    termsUrl: wsRow?.terms_url ?? "",
    workspaceId,
  };
}

export async function updateWorkspaceSettings(
  actorUserId: string,
  workspaceId: string,
  rawInput: unknown,
  database: DbExecutor = getDb(),
  env: EnvSource = process.env,
): Promise<WorkspaceSettingsView> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para alterar as configurações deste departamento.",
      403,
    );
  }

  const parsed = updateWorkspaceSettingsSchema.safeParse(rawInput);

  if (!parsed.success) {
    throw new WorkspaceError(
      parsed.error.issues[0]?.message ?? "Configurações inválidas.",
      400,
    );
  }

  const existing = await readWorkspaceSettingsRow(workspaceId, database);
  const input = parsed.data;

  const nextOrganizationName =
    input.organizationName !== undefined
      ? nonEmpty(input.organizationName)
      : (existing?.organization_name ?? null);
  const nextBrandColor =
    input.brandColor !== undefined
      ? input.brandColor.trim() === ""
        ? null
        : normalizeBrandColor(input.brandColor)
      : (existing?.brand_color ?? null);
  const nextSenderAddress =
    input.senderAddress !== undefined
      ? nonEmpty(input.senderAddress)
      : (existing?.sender_address ?? null);
  const nextSupportAddress =
    input.supportAddress !== undefined
      ? nonEmpty(input.supportAddress)
      : (existing?.support_address ?? null);
  const nextTermsUrl =
    input.termsUrl !== undefined
      ? nonEmpty(input.termsUrl)
      : (existing?.terms_url ?? null);
  const nextPrivacyUrl =
    input.privacyUrl !== undefined
      ? nonEmpty(input.privacyUrl)
      : (existing?.privacy_url ?? null);
  const nextConsentDisclosure =
    input.consentDisclosure !== undefined
      ? nonEmpty(input.consentDisclosure)
      : (existing?.consent_disclosure ?? null);
  const nextEvoInstance =
    input.evolutionInstanceName !== undefined
      ? nonEmpty(input.evolutionInstanceName)
      : (existing?.evolution_instance_name ?? null);
  let nextEvoUrl: string | null = existing?.evolution_api_url ?? null;
  if (input.evolutionApiUrl !== undefined) {
    const candidate = nonEmpty(input.evolutionApiUrl);
    if (candidate) {
      try {
        nextEvoUrl = parseWebhookUrl(candidate, env)
          .toString()
          .replace(/\/+$/, "");
      } catch (error) {
        if (error instanceof WebhookUrlError) {
          throw new WorkspaceError(
            `URL da Evolution API inválida: ${error.message}`,
            400,
          );
        }
        throw error;
      }
    } else {
      nextEvoUrl = null;
    }
  }

  let nextEvoKeyEnc = existing?.evolution_api_key_enc ?? null;
  if (input.clearEvolutionApiKey) {
    nextEvoKeyEnc = null;
  } else if (input.evolutionApiKey && input.evolutionApiKey.trim().length > 0) {
    nextEvoKeyEnc = sealEvolutionApiKey(input.evolutionApiKey.trim(), env);
  }

  await database.query(
    `
      INSERT INTO public.workspace_settings (
        workspace_id,
        organization_name,
        brand_color,
        sender_address,
        support_address,
        terms_url,
        privacy_url,
        consent_disclosure,
        evolution_instance_name,
        evolution_api_url,
        evolution_api_key_enc,
        updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now()
      )
      ON CONFLICT (workspace_id) DO UPDATE SET
        organization_name = EXCLUDED.organization_name,
        brand_color = EXCLUDED.brand_color,
        sender_address = EXCLUDED.sender_address,
        support_address = EXCLUDED.support_address,
        terms_url = EXCLUDED.terms_url,
        privacy_url = EXCLUDED.privacy_url,
        consent_disclosure = EXCLUDED.consent_disclosure,
        evolution_instance_name = EXCLUDED.evolution_instance_name,
        evolution_api_url = EXCLUDED.evolution_api_url,
        evolution_api_key_enc = EXCLUDED.evolution_api_key_enc,
        updated_at = now()
    `,
    [
      workspaceId,
      nextOrganizationName,
      nextBrandColor,
      nextSenderAddress,
      nextSupportAddress,
      nextTermsUrl,
      nextPrivacyUrl,
      nextConsentDisclosure,
      nextEvoInstance,
      nextEvoUrl,
      nextEvoKeyEnc,
    ],
  );

  return getWorkspaceSettingsView(actorUserId, workspaceId, database, env);
}

export async function saveWorkspaceBrandLogo(
  actorUserId: string,
  workspaceId: string,
  bytes: Uint8Array,
  database: DbExecutor = getDb(),
): Promise<{ logoUrl: string; version: string }> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para alterar o logotipo deste departamento.",
      403,
    );
  }

  const contentType = checkLogoUpload(bytes);
  const version = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  const logoKey = `workspaces/${workspaceId}/logo-${version}`;

  await database.query(
    `
      INSERT INTO public.workspace_settings (
        workspace_id,
        logo_key,
        logo_hash,
        logo_content_type,
        logo_data,
        updated_at
      ) VALUES ($1, $2, $3, $4, $5, now())
      ON CONFLICT (workspace_id) DO UPDATE SET
        logo_key = EXCLUDED.logo_key,
        logo_hash = EXCLUDED.logo_hash,
        logo_content_type = EXCLUDED.logo_content_type,
        logo_data = EXCLUDED.logo_data,
        updated_at = now()
    `,
    [workspaceId, logoKey, version, contentType, Buffer.from(bytes)],
  );

  return {
    logoUrl: buildWorkspaceBrandLogoPath(workspaceId, version),
    version,
  };
}

export async function removeWorkspaceBrandLogo(
  actorUserId: string,
  workspaceId: string,
  database: DbExecutor = getDb(),
): Promise<void> {
  if (!(await canUserManageWorkspace(actorUserId, workspaceId, database))) {
    throw new WorkspaceError(
      "Você não tem permissão para remover o logotipo deste departamento.",
      403,
    );
  }

  await database.query(
    `
      UPDATE public.workspace_settings
      SET
        logo_key = NULL,
        logo_hash = NULL,
        logo_content_type = NULL,
        logo_data = NULL,
        updated_at = now()
      WHERE workspace_id = $1
    `,
    [workspaceId],
  );
}

export async function readWorkspaceBrandLogo(
  workspaceId: string,
  database: DbExecutor = getDb(),
): Promise<BrandLogo | null> {
  try {
    const row = await queryOne<{
      logo_content_type: LogoContentType | null;
      logo_data: Buffer | null;
      logo_hash: string | null;
    }>(
      database,
      `
        SELECT logo_content_type, logo_data, logo_hash
        FROM public.workspace_settings
        WHERE workspace_id = $1
        LIMIT 1
      `,
      [workspaceId],
    );

    if (!row?.logo_data || !row.logo_content_type || !row.logo_hash) {
      return null;
    }

    return {
      bytes: new Uint8Array(row.logo_data),
      contentType: row.logo_content_type,
      version: row.logo_hash,
    };
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return null;
    }

    throw error;
  }
}

export { BrandLogoError };
