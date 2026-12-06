export type SettingsSectionId =
  | "ancoras"
  | "api-keys"
  | "canais"
  | "empresas"
  | "identidade"
  | "membros"
  | "sistema"
  | "webhooks";

export type SettingsGroupId = "developers" | "platform" | "workspace";

export const GROUP_LABELS: Record<SettingsGroupId, string> = {
  developers: "Desenvolvedores",
  platform: "Plataforma",
  workspace: "Departamento",
};

const ACCOUNT_ALIASES = new Set(["account", "conta", "minha-conta", "perfil"]);

const GLOBAL_ALIASES = new Set([
  "assinatura",
  "departamentos",
  "empresas",
  "global",
  "padroes-globais",
  "plataforma",
  "seguranca",
  "sistema",
  "workspaces",
]);

const SECTION_ALIASES: Record<string, SettingsSectionId> = {
  ancoras: "ancoras",
  anchors: "ancoras",
  "api-keys": "api-keys",
  assinatura: "sistema",
  canais: "canais",
  "chaves-api": "api-keys",
  departamentos: "empresas",
  email: "canais",
  empresas: "empresas",
  equipe: "membros",
  geral: "identidade",
  global: "sistema",
  identidade: "identidade",
  integracoes: "api-keys",
  marca: "identidade",
  membros: "membros",
  "motor-ancoras": "ancoras",
  notificacoes: "canais",
  organizacao: "identidade",
  "padroes-globais": "sistema",
  permissoes: "membros",
  plataforma: "sistema",
  seguranca: "sistema",
  sistema: "sistema",
  webhooks: "webhooks",
  whatsapp: "canais",
  workspaces: "empresas",
};

export function isAccountSettingsAlias(
  raw: string | null | undefined,
): boolean {
  if (!raw) {
    return false;
  }
  return ACCOUNT_ALIASES.has(raw.trim().toLowerCase());
}

export function isGlobalSettingsAlias(raw: string | null | undefined): boolean {
  if (!raw) {
    return false;
  }
  return GLOBAL_ALIASES.has(raw.trim().toLowerCase());
}

export function normalizeSettingsSection(
  raw: string | null | undefined,
): SettingsSectionId | null {
  if (!raw) {
    return null;
  }

  return SECTION_ALIASES[raw.trim().toLowerCase()] ?? null;
}
