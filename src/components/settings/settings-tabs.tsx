"use client";

import {
  Bell,
  Palette,
  Plug,
  ServerCog,
  User,
  Users,
} from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { IntegrationsPanel } from "@/components/settings/integrations-panel";
import {
  OrganizationSettings,
  type DirtyOrganizationSection,
} from "@/components/settings/organization-settings";
import { SettingsShell } from "@/components/settings/settings-shell";
import { UpdatesPanel } from "@/components/settings/updates-panel";
import {
  WorkspaceSettingsPanel,
  type WorkspaceSettingsSection,
} from "@/components/settings/workspace-settings-panel";
import { WorkspacesPanel } from "@/components/settings/workspaces-panel";
import { PageHeader } from "@/components/shared/page-header";
import type { OrganizationSettingsView } from "@/lib/organization-settings";
import type { UpdateStatus } from "@/lib/software-update";
import type { WorkspaceSettingsView } from "@/lib/workspace-settings";

export type SettingsTabId =
  | "canais"
  | "conta"
  | "identidade"
  | "integracoes"
  | "membros"
  | "sistema";

type TabDefinition = {
  icon: typeof User;
  id: SettingsTabId;
  label: string;
  scope: "account" | "global" | "workspace";
};

const TAB_ALIASES: Record<string, SettingsTabId> = {
  assinatura: "sistema",
  canais: "canais",
  conta: "conta",
  email: "canais",
  geral: "identidade",
  identidade: "identidade",
  integracoes: "integracoes",
  marca: "identidade",
  membros: "membros",
  notificacoes: "canais",
  organizacao: "identidade",
  permissoes: "membros",
  seguranca: "sistema",
  sistema: "sistema",
  whatsapp: "canais",
};

export function normalizeSettingsTab(
  raw: string | null | undefined,
): SettingsTabId | null {
  if (!raw) {
    return null;
  }

  return TAB_ALIASES[raw.trim().toLowerCase()] ?? null;
}

type SettingsTabsProps = {
  canManageActiveWorkspace: boolean;
  canManageWorkspaces: boolean;
  closureBlockedReason: string | null;
  initialOrganizationSettings: OrganizationSettingsView | null;
  initialProfile: {
    email: string;
    fullName: string;
  };
  initialTab: string | null;
  initialUpdateStatus: UpdateStatus | null;
  initialWorkspaceSettings: WorkspaceSettingsView | null;
  isAdmin: boolean;
  twoFactor: {
    enabled: boolean;
    hasPassword: boolean;
    required: boolean;
    ssoProviderName: string | null;
  };
  workspaceName: string | null;
};

export function SettingsTabs({
  canManageActiveWorkspace,
  canManageWorkspaces,
  closureBlockedReason,
  initialOrganizationSettings,
  initialProfile,
  initialTab,
  initialUpdateStatus,
  initialWorkspaceSettings,
  isAdmin,
  twoFactor,
  workspaceName,
}: SettingsTabsProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const tabs = useMemo<TabDefinition[]>(() => {
    const list: TabDefinition[] = [];

    if (canManageActiveWorkspace && initialWorkspaceSettings && workspaceName) {
      list.push(
        {
          icon: Palette,
          id: "identidade",
          label: "Identidade & Marca",
          scope: "workspace",
        },
        {
          icon: Bell,
          id: "canais",
          label: "Canais & Notificações",
          scope: "workspace",
        },
        {
          icon: Plug,
          id: "integracoes",
          label: "Integrações (API & Webhooks)",
          scope: "workspace",
        },
      );
    }

    if (canManageWorkspaces) {
      list.push({
        icon: Users,
        id: "membros",
        label: "Membros & Permissões",
        scope: "workspace",
      });
    }

    list.push({
      icon: User,
      id: "conta",
      label: "Minha Conta",
      scope: "account",
    });

    if (isAdmin && initialOrganizationSettings) {
      list.push({
        icon: ServerCog,
        id: "sistema",
        label: "Sistema / Padrões Globais",
        scope: "global",
      });
    }

    return list;
  }, [
    canManageActiveWorkspace,
    canManageWorkspaces,
    initialOrganizationSettings,
    initialWorkspaceSettings,
    isAdmin,
    workspaceName,
  ]);

  const resolveAllowedTab = useCallback(
    (candidate: string | null | undefined): SettingsTabId => {
      const normalized = normalizeSettingsTab(candidate);
      if (normalized && tabs.some((tab) => tab.id === normalized)) {
        return normalized;
      }
      return tabs[0]?.id ?? "conta";
    },
    [tabs],
  );

  const [activeTab, setActiveTab] = useState<SettingsTabId>(() =>
    resolveAllowedTab(initialTab),
  );
  const [accountDirty, setAccountDirty] = useState(false);
  const [dirtyWorkspaceSections, setDirtyWorkspaceSections] = useState<
    WorkspaceSettingsSection[]
  >([]);
  const [dirtyOrgSections, setDirtyOrgSections] = useState<
    DirtyOrganizationSection[]
  >([]);

  useEffect(() => {
    const paramTab = searchParams.get("tab");
    if (paramTab) {
      setActiveTab(resolveAllowedTab(paramTab));
    }
  }, [resolveAllowedTab, searchParams]);

  const dirtyTabs = useMemo(() => {
    const set = new Set<SettingsTabId>();
    if (accountDirty) {
      set.add("conta");
    }
    for (const section of dirtyWorkspaceSections) {
      set.add(section);
    }
    if (dirtyOrgSections.length > 0) {
      set.add("sistema");
    }
    return set;
  }, [accountDirty, dirtyOrgSections.length, dirtyWorkspaceSections]);

  useEffect(() => {
    if (dirtyTabs.size === 0) {
      return;
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [dirtyTabs.size]);

  const selectTab = useCallback(
    (nextTab: SettingsTabId) => {
      setActiveTab(nextTab);
      const nextParams = new URLSearchParams(searchParams.toString());
      nextParams.set("tab", nextTab);
      router.replace(`${pathname}?${nextParams.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const dirtyTabLabels = useMemo(
    () =>
      tabs
        .filter((tab) => dirtyTabs.has(tab.id))
        .map((tab) => ({ id: tab.id, label: tab.label })),
    [dirtyTabs, tabs],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        description={
          workspaceName && canManageActiveWorkspace
            ? `Gerencie identidade, canais, integrações e membros da empresa ativa (${workspaceName}), além da sua conta${isAdmin ? " e padrões globais do sistema" : ""}.`
            : "Gerencie seu perfil, segurança da conta e configurações disponíveis."
        }
        title="Configurações"
      />

      {tabs.length > 1 ? (
        <div className="space-y-3">
          {/* Mobile dropdown */}
          <div className="sm:hidden">
            <label className="sr-only" htmlFor="settings-tab-select">
              Seção de configurações
            </label>
            <select
              className="field-input w-full font-semibold"
              id="settings-tab-select"
              onChange={(event) =>
                selectTab(resolveAllowedTab(event.target.value))
              }
              value={activeTab}
            >
              {tabs.map((tab) => (
                <option key={tab.id} value={tab.id}>
                  {tab.label}
                  {dirtyTabs.has(tab.id) ? " • alterações não salvas" : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Desktop horizontal tab bar */}
          <div
            aria-label="Seções de configurações"
            className="hidden items-center gap-1.5 overflow-x-auto border-b border-(--border) pb-2 sm:flex"
            role="tablist"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.id;
              const hasUnsaved = dirtyTabs.has(tab.id);

              return (
                <button
                  aria-controls={`settings-panel-${tab.id}`}
                  aria-selected={isSelected}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                    isSelected
                      ? "bg-(--accent-softer) text-(--accent-ink) ring-1 ring-(--accent)/30"
                      : "text-(--secondary) hover:bg-(--surface) hover:text-(--fg)"
                  }`}
                  id={`settings-tab-${tab.id}`}
                  key={tab.id}
                  onClick={() => selectTab(tab.id)}
                  role="tab"
                  type="button"
                >
                  <Icon aria-hidden="true" className="size-4 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.scope === "global" ? (
                    <span className="rounded-md bg-(--surface-subtle) px-1.5 py-0.5 text-[0.65rem] font-bold uppercase tracking-wide text-(--tertiary)">
                      Global
                    </span>
                  ) : null}
                  {hasUnsaved ? (
                    <span
                      aria-label="Alterações não salvas"
                      className="size-2 rounded-full bg-amber-500"
                      title="Alterações não salvas"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {dirtyTabLabels.length > 0 ? (
        <div
          className="notice notice-warning flex flex-wrap items-center justify-between gap-2"
          role="status"
        >
          <p>
            Você tem alterações não salvas em{" "}
            <strong>
              {dirtyTabLabels.map((item) => item.label).join(", ")}
            </strong>
            . Suas edições permanecem preservadas enquanto você alterna entre as
            abas — lembre-se de salvar.
          </p>
          {!dirtyTabs.has(activeTab) && dirtyTabLabels[0] ? (
            <button
              className="btn-quiet shrink-0 text-xs"
              onClick={() => selectTab(dirtyTabLabels[0]!.id)}
              type="button"
            >
              Ir para {dirtyTabLabels[0]!.label}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Workspace Settings: Identidade & Marca + Canais & Notificações (single mounted instance) */}
      {canManageActiveWorkspace && initialWorkspaceSettings && workspaceName ? (
        <div
          aria-labelledby={
            activeTab === "identidade" || activeTab === "canais"
              ? `settings-tab-${activeTab}`
              : undefined
          }
          className={
            activeTab === "identidade" || activeTab === "canais"
              ? "space-y-6"
              : "hidden"
          }
          id={
            activeTab === "identidade" || activeTab === "canais"
              ? `settings-panel-${activeTab}`
              : undefined
          }
          role={
            activeTab === "identidade" || activeTab === "canais"
              ? "tabpanel"
              : undefined
          }
        >
          <WorkspaceSettingsPanel
            activeSection={
              activeTab === "identidade" || activeTab === "canais"
                ? activeTab
                : "hidden"
            }
            initialSettings={initialWorkspaceSettings}
            onDirtySectionsChange={setDirtyWorkspaceSections}
            workspaceName={workspaceName}
          />
        </div>
      ) : null}

      {/* Integrações — API & Webhooks (Workspace) */}
      {activeTab === "integracoes" &&
      canManageActiveWorkspace &&
      workspaceName ? (
        <div
          aria-labelledby="settings-tab-integracoes"
          className="space-y-4"
          id="settings-panel-integracoes"
          role="tabpanel"
        >
          <div className="notice notice-accent" role="note">
            <p>
              <strong>Isolamento por empresa:</strong> todas as chaves de API (
              <code>sk_live_…</code>) e webhooks cadastrados abaixo pertencem
              exclusivamente ao workspace <strong>{workspaceName}</strong> e não
              acessam nem recebem eventos de outras empresas.
            </p>
          </div>
          <IntegrationsPanel workspaceName={workspaceName} />
        </div>
      ) : null}

      {/* Membros & Permissões (Workspace) */}
      {activeTab === "membros" && canManageWorkspaces ? (
        <div
          aria-labelledby="settings-tab-membros"
          className="space-y-6"
          id="settings-panel-membros"
          role="tabpanel"
        >
          <WorkspacesPanel isGlobalAdmin={isAdmin} />
        </div>
      ) : null}

      {/* Minha Conta (kept mounted) */}
      <div
        aria-labelledby="settings-tab-conta"
        className={activeTab === "conta" ? "space-y-6" : "hidden"}
        id="settings-panel-conta"
        role="tabpanel"
      >
        <SettingsShell
          closureBlockedReason={closureBlockedReason}
          hideHeader
          initialProfile={initialProfile}
          onDirtyChange={setAccountDirty}
          twoFactor={twoFactor}
        />
      </div>

      {/* Sistema / Padrões Globais (apenas super-admin global user.role === 'admin') */}
      {isAdmin && initialOrganizationSettings ? (
        <div
          aria-labelledby="settings-tab-sistema"
          className={activeTab === "sistema" ? "space-y-6" : "hidden"}
          id="settings-panel-sistema"
          role="tabpanel"
        >
          <OrganizationSettings
            activeSection="all"
            initialSettings={initialOrganizationSettings}
            onDirtySectionsChange={setDirtyOrgSections}
          />
          {initialUpdateStatus ? (
            <UpdatesPanel initialStatus={initialUpdateStatus} />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
