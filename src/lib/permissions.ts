export const WORKSPACE_PERMISSIONS = [
  "envelopes.view_all",
  "envelopes.create",
  "envelopes.remind",
  "envelopes.void",
  "envelopes.download",
  "templates.manage",
  "workspace.settings",
  "workspace.members",
  "workspace.developers",
] as const;

export type WorkspacePermission = (typeof WORKSPACE_PERMISSIONS)[number];

export type PermissionCategoryId =
  | "developers"
  | "envelopes"
  | "templates"
  | "workspace";

export type PermissionMetadata = {
  category: PermissionCategoryId;
  description: string;
  id: WorkspacePermission;
  label: string;
};

export const PERMISSION_CATEGORIES: ReadonlyArray<{
  id: PermissionCategoryId;
  label: string;
}> = [
  { id: "envelopes", label: "Envelopes" },
  { id: "templates", label: "Modelos" },
  { id: "workspace", label: "Empresa" },
  { id: "developers", label: "Desenvolvedores" },
];

export const PERMISSION_METADATA: Record<
  WorkspacePermission,
  PermissionMetadata
> = {
  "envelopes.view_all": {
    category: "envelopes",
    description:
      "Ver todos os envelopes da empresa (sem esta permissão, vê apenas os criados por si mesmo).",
    id: "envelopes.view_all",
    label: "Ver todos os envelopes",
  },
  "envelopes.create": {
    category: "envelopes",
    description: "Criar e enviar novos envelopes para assinatura.",
    id: "envelopes.create",
    label: "Criar e enviar envelopes",
  },
  "envelopes.remind": {
    category: "envelopes",
    description: "Reenviar lembretes e copiar links de assinatura pendentes.",
    id: "envelopes.remind",
    label: "Reenviar lembretes e links",
  },
  "envelopes.void": {
    category: "envelopes",
    description: "Cancelar ou anular envelopes que ainda estão pendentes.",
    id: "envelopes.void",
    label: "Cancelar envelopes",
  },
  "envelopes.download": {
    category: "envelopes",
    description: "Baixar PDFs assinados, originais e visualizar trilha de auditoria.",
    id: "envelopes.download",
    label: "Baixar PDFs e ver auditoria",
  },
  "templates.manage": {
    category: "templates",
    description: "Criar, editar e excluir modelos, pastas e etiquetas.",
    id: "templates.manage",
    label: "Gerenciar modelos e organização",
  },
  "workspace.settings": {
    category: "workspace",
    description: "Editar identidade visual, marca, textos legais e canais de envio.",
    id: "workspace.settings",
    label: "Configurar identidade e canais",
  },
  "workspace.members": {
    category: "workspace",
    description: "Gerenciar membros, perfis e alçadas de acesso da empresa.",
    id: "workspace.members",
    label: "Gerenciar membros e perfis",
  },
  "workspace.developers": {
    category: "developers",
    description: "Gerenciar chaves de API (sk_live_…) e Webhooks da empresa.",
    id: "workspace.developers",
    label: "Gerenciar API e Webhooks",
  },
};

export type DefaultWorkspaceRoleSeed = {
  description: string;
  isSystem: boolean;
  name: string;
  permissions: readonly WorkspacePermission[];
  slug: string;
};

export const DEFAULT_WORKSPACE_ROLES: readonly DefaultWorkspaceRoleSeed[] = [
  {
    description: "Acesso total à empresa, membros, perfis, marca e integrações.",
    isSystem: true,
    name: "Admin da Empresa",
    permissions: [...WORKSPACE_PERMISSIONS],
    slug: "admin",
  },
  {
    description:
      "Gerencia todos os envelopes, lembretes, cancelamentos, downloads e modelos da empresa.",
    isSystem: false,
    name: "Gestor / Secretaria",
    permissions: [
      "envelopes.view_all",
      "envelopes.create",
      "envelopes.remind",
      "envelopes.void",
      "envelopes.download",
      "templates.manage",
    ],
    slug: "manager",
  },
  {
    description:
      "Cria, envia, reenvia lembretes e baixa os próprios envelopes.",
    isSystem: false,
    name: "Operador",
    permissions: [
      "envelopes.create",
      "envelopes.remind",
      "envelopes.download",
    ],
    slug: "operator",
  },
  {
    description:
      "Visualiza todos os envelopes, auditoria e baixa documentos em modo somente leitura.",
    isSystem: false,
    name: "Auditor (Somente Leitura)",
    permissions: ["envelopes.view_all", "envelopes.download"],
    slug: "auditor",
  },
];

export function isWorkspacePermission(
  value: unknown,
): value is WorkspacePermission {
  return (
    typeof value === "string" &&
    (WORKSPACE_PERMISSIONS as readonly string[]).includes(value)
  );
}

export function sanitizeWorkspacePermissions(
  raw: unknown,
): WorkspacePermission[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<WorkspacePermission>();
  for (const item of raw) {
    if (isWorkspacePermission(item)) {
      seen.add(item);
    }
  }
  return Array.from(seen);
}
