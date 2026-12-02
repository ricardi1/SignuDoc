"use client";

import {
  Bell,
  Building2,
  FileSignature,
  Plug,
  ShieldCheck,
  User,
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
import { WorkspacesPanel } from "@/components/settings/workspaces-panel";
import { PageHeader } from "@/components/shared/page-header";
import type { OrganizationSettingsView } from "@/lib/organization-settings";
import type { UpdateStatus } from "@/lib/software-update";

export type SettingsTabId =
  | "assinatura"
  | "conta"
  | "geral"
  | "integracoes"
  | "notificacoes"
  | "seguranca";

type TabDefinition = {
  icon: typeof User;
  id: SettingsTabId;
  label: string;
};

const TAB_ALIASES: Record<string, SettingsTabId> = {
  assinatura: "assinatura",
  conta: "conta",
  documentos: "assinatura",
  email: "notificacoes",
  geral: "geral",
  integracoes: "integracoes",
  notificacoes: "notificacoes",
  organizacao: "geral",
  seguranca: "seguranca",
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
  canManageActiveWorkspaceIntegrations: boolean;
  canManageWorkspaces: boolean;
  closureBlockedReason: string | null;
  initialOrganizationSettings: OrganizationSettingsView | null;
  initialProfile: {
    email: string;
    fullName: string;
  };
  initialTab: string | null;
  initialUpdateStatus: UpdateStatus | null;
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
  canManageActiveWorkspaceIntegrations,
  canManageWorkspaces,
  closureBlockedReason,
  initialOrganizationSettings,
  initialProfile,
  initialTab,
  initialUpdateStatus,
  isAdmin,
  twoFactor,
  workspaceName,
}: SettingsTabsProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const hosted = initialOrganizationSettings?.hosted ?? false;

  const tabs = useMemo<TabDefinition[]>(() => {
    const list: TabDefinition[] = [
      { icon: User, id: "conta", label: "Minha Conta" },
    ];

    if (isAdmin || canManageWorkspaces) {
      list.push({ icon: Building2, id: "geral", label: "Geral / Organização" });
    }

    if (isAdmin) {
      list.push({
        icon: FileSignature,
        id: "assinatura",
        label: "Assinatura & Documentos",
      });
      list.push({ icon: Bell, id: "notificacoes", label: "Notificações" });
    }

    if (
      (canManageActiveWorkspaceIntegrations && workspaceName) ||
      (isAdmin && !hosted)
    ) {
      list.push({ icon: Plug, id: "integracoes", label: "Integrações" });
    }

    if (isAdmin) {
      list.push({
        icon: ShieldCheck,
        id: "seguranca",
        label: "Segurança & Acesso",
      });
    }

    return list;
  }, [
    canManageActiveWorkspaceIntegrations,
    canManageWorkspaces,
    hosted,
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
  const [dirtyOrgSections, setDirtyOrgSections] = useState<
    DirtyOrganizationSection[]
  >([]);

  // Sync when URL query string changes (e.g., browser Back/Forward).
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
    for (const section of dirtyOrgSections) {
      set.add(section);
    }
    return set;
  }, [accountDirty, dirtyOrgSections]);

  // Warn before closing/reloading browser tab if there are unsaved changes.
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
        description="Gerencie sua conta, organização, regras de assinatura, notificações, integrações e segurança."
        title="Configurações"
      />

      {tabs.length > 1 ? (
        <div className="space-y-3">
          {/* Mobile selector */}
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
            . Suas edições permanecem mantidas enquanto você navega entre as
            abas — lembre-se de clicar em salvar.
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

      {/* Minha Conta (kept mounted so unsaved edits and feedback persist) */}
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

      {/* Organization Settings (single mounted instance across org tabs so state is never lost) */}
      {isAdmin && initialOrganizationSettings ? (
        <div
          aria-labelledby={
            activeTab !== "conta" ? `settings-tab-${activeTab}` : undefined
          }
          className={activeTab === "conta" ? "hidden" : "space-y-6"}
          id={activeTab !== "conta" ? `settings-panel-${activeTab}` : undefined}
          role={activeTab !== "conta" ? "tabpanel" : undefined}
        >
          <OrganizationSettings
            activeSection={activeTab}
            initialSettings={initialOrganizationSettings}
            onDirtySectionsChange={setDirtyOrgSections}
          />
        </div>
      ) : null}

      {/* Workspaces & Software Updates in Geral / Organização */}
      {activeTab === "geral" ? (
        <div className="space-y-6">
          {canManageWorkspaces ? (
            <WorkspacesPanel isGlobalAdmin={isAdmin} />
          ) : null}
          {isAdmin && initialUpdateStatus ? (
            <UpdatesPanel initialStatus={initialUpdateStatus} />
          ) : null}
        </div>
      ) : null}

      {/* Workspace-level API keys & webhooks in Integrações */}
      {activeTab === "integracoes" &&
      canManageActiveWorkspaceIntegrations &&
      workspaceName ? (
        <IntegrationsPanel workspaceName={workspaceName} />
      ) : null}
    </div>
  );
}
