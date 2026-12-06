"use client";

import {
  Activity,
  Anchor,
  Bell,
  Building2,
  KeyRound,
  Palette,
  ServerCog,
  ShieldCheck,
  Users,
  Webhook,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { CompaniesListClient } from "@/components/companies/CompaniesListClient";
import { AnchorRulesPanel } from "@/components/settings/AnchorRulesPanel";
import { AuditLogsPanel } from "@/components/settings/AuditLogsPanel";
import { IntegrationsPanel } from "@/components/settings/integrations-panel";
import { MonitoringAlertsPanel } from "@/components/settings/MonitoringAlertsPanel";
import {
  OrganizationSettings,
  type DirtyOrganizationSection,
} from "@/components/settings/organization-settings";
import { UpdatesPanel } from "@/components/settings/updates-panel";
import {
  WorkspaceSettingsPanel,
  type WorkspaceSettingsSection,
} from "@/components/settings/workspace-settings-panel";
import { ShellButton } from "@/components/shared/form-shell";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { UsersManagementClient } from "@/components/users/UsersManagementClient";
import { cn } from "@/lib/cn";
import type { CompanyWithStats } from "@/lib/companies";
import type { OrganizationSettingsView } from "@/lib/organization-settings";
import type { WorkspacePermission } from "@/lib/permissions";
import {
  GROUP_LABELS,
  isAccountSettingsAlias,
  normalizeSettingsSection,
  type SettingsGroupId,
  type SettingsSectionId,
} from "@/lib/settings-navigation";
import type { UpdateStatus } from "@/lib/software-update";
import type {
  ManagedCompanyOption,
  ManagedUserRecord,
} from "@/lib/users-management";
import type { WorkspaceSettingsView } from "@/lib/workspace-settings";

export type { SettingsSectionId };

type SectionDefinition = {
  group: SettingsGroupId;
  icon: typeof Palette;
  id: SettingsSectionId;
  label: string;
};

type InitialUsersData = {
  activeGlobalAdminCount: number;
  currentUserId: string;
  isGlobalAdmin: boolean;
  manageableCompanies: ManagedCompanyOption[];
  users: ManagedUserRecord[];
};

type SettingsTabsProps = {
  canManageActiveWorkspace: boolean;
  canManageCompanies?: boolean;
  canManageWorkspaces: boolean;
  companyId?: string | null;
  currentUserId: string;
  initialCompanies?: CompanyWithStats[];
  initialOrganizationSettings: OrganizationSettingsView | null;
  initialSection: string | null;
  initialUpdateStatus: UpdateStatus | null;
  initialUsersData?: InitialUsersData | null;
  initialWorkspaceSettings: WorkspaceSettingsView | null;
  isAdmin: boolean;
  userPermissions?: WorkspacePermission[];
  workspaceBrandColor: string | null;
  workspaceId: string;
  workspaceLogoUrl: string | null;
  workspaceName: string;
};

export function SettingsTabs({
  canManageActiveWorkspace,
  canManageCompanies = false,
  companyId,
  currentUserId,
  initialCompanies = [],
  initialOrganizationSettings,
  initialSection,
  initialUpdateStatus,
  initialUsersData = null,
  initialWorkspaceSettings,
  isAdmin,
  userPermissions = [],
  workspaceBrandColor,
  workspaceId,
  workspaceLogoUrl,
  workspaceName,
}: SettingsTabsProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const canManageSettings =
    canManageActiveWorkspace || userPermissions.includes("workspace.settings");
  const canManageDevelopers =
    canManageActiveWorkspace ||
    userPermissions.includes("workspace.developers");

  const sections = useMemo<SectionDefinition[]>(() => {
    const list: SectionDefinition[] = [];

    // 1. Gestão: Empresas, Usuários e Perfis, Monitoramento e Alertas, Auditoria (LGPD)
    if (canManageCompanies || isAdmin) {
      list.push(
        {
          group: "organization",
          icon: Building2,
          id: "empresas",
          label: "Empresas",
        },
        {
          group: "organization",
          icon: Users,
          id: "usuarios",
          label: "Usuários e Perfis",
        },
        {
          group: "organization",
          icon: Activity,
          id: "monitoramento",
          label: "Monitoramento e Alertas",
        },
        {
          group: "organization",
          icon: ShieldCheck,
          id: "auditoria",
          label: "Auditoria (LGPD)",
        },
      );
    }

    // 2. Automação & Integrações: Motor de Âncoras, Chaves de API, Webhooks
    if (canManageDevelopers) {
      list.push(
        {
          group: "developers",
          icon: Anchor,
          id: "ancoras",
          label: "Motor de Âncoras",
        },
        {
          group: "developers",
          icon: KeyRound,
          id: "api-keys",
          label: "Chaves de API",
        },
        {
          group: "developers",
          icon: Webhook,
          id: "webhooks",
          label: "Webhooks",
        },
      );
    }

    // 3. Departamento: Identidade & Marca, Canais de Envio
    if (canManageSettings && initialWorkspaceSettings) {
      list.push(
        {
          group: "workspace",
          icon: Palette,
          id: "identidade",
          label: "Identidade & Marca",
        },
        {
          group: "workspace",
          icon: Bell,
          id: "canais",
          label: "Canais de Envio",
        },
      );
    }

    // 4. Plataforma (somente Administrador Geral)
    if (isAdmin && initialOrganizationSettings) {
      list.push({
        group: "platform",
        icon: ServerCog,
        id: "sistema",
        label: "Padrões Globais",
      });
    }

    return list;
  }, [
    canManageCompanies,
    canManageDevelopers,
    canManageSettings,
    initialOrganizationSettings,
    initialWorkspaceSettings,
    isAdmin,
  ]);

  const groupedSections = useMemo(() => {
    const groups: Array<{
      id: SettingsGroupId;
      items: SectionDefinition[];
      label: string;
    }> = [];

    for (const groupId of [
      "organization",
      "developers",
      "workspace",
      "platform",
    ] as SettingsGroupId[]) {
      const items = sections.filter((section) => section.group === groupId);
      if (items.length > 0) {
        groups.push({
          id: groupId,
          items,
          label: GROUP_LABELS[groupId],
        });
      }
    }

    return groups;
  }, [sections]);

  const resolveAllowedSection = useCallback(
    (candidate: string | null | undefined): SettingsSectionId | null => {
      const normalized = normalizeSettingsSection(candidate);
      if (normalized && sections.some((section) => section.id === normalized)) {
        return normalized;
      }
      return sections[0]?.id ?? null;
    },
    [sections],
  );

  const [activeSection, setActiveSection] = useState<SettingsSectionId | null>(
    () => resolveAllowedSection(initialSection),
  );
  const [pendingSection, setPendingSection] =
    useState<SettingsSectionId | null>(null);
  const [dirtyWorkspaceSections, setDirtyWorkspaceSections] = useState<
    WorkspaceSettingsSection[]
  >([]);
  const [dirtyOrgSections, setDirtyOrgSections] = useState<
    DirtyOrganizationSection[]
  >([]);
  const [apiKeysDirty, setApiKeysDirty] = useState(false);
  const [webhooksDirty, setWebhooksDirty] = useState(false);

  // Sync URL query params (?section= ou ?tab= legado) e hash #organization
  useEffect(() => {
    const paramValue = searchParams.get("section") ?? searchParams.get("tab");
    if (isAccountSettingsAlias(paramValue)) {
      router.replace("/account");
      return;
    }

    if (paramValue) {
      const allowed = resolveAllowedSection(paramValue);
      if (allowed) {
        setActiveSection(allowed);
      }
      return;
    }

    if (
      typeof window !== "undefined" &&
      window.location.hash === "#organization" &&
      isAdmin
    ) {
      const allowed = resolveAllowedSection("sistema");
      if (allowed) {
        setActiveSection(allowed);
      }
    }
  }, [isAdmin, resolveAllowedSection, router, searchParams]);

  const dirtySections = useMemo(() => {
    const set = new Set<SettingsSectionId>();
    for (const section of dirtyWorkspaceSections) {
      set.add(section);
    }
    if (apiKeysDirty) {
      set.add("api-keys");
    }
    if (webhooksDirty) {
      set.add("webhooks");
    }
    if (dirtyOrgSections.length > 0) {
      set.add("sistema");
    }
    return set;
  }, [
    apiKeysDirty,
    dirtyOrgSections.length,
    dirtyWorkspaceSections,
    webhooksDirty,
  ]);

  useEffect(() => {
    if (dirtySections.size === 0) {
      return;
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [dirtySections.size]);

  const commitSectionChange = useCallback(
    (nextSection: SettingsSectionId) => {
      setActiveSection(nextSection);
      const nextParams = new URLSearchParams(searchParams.toString());
      nextParams.delete("tab");
      nextParams.set("section", nextSection);
      router.replace(`${pathname}?${nextParams.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const requestSectionChange = useCallback(
    (nextSection: SettingsSectionId) => {
      if (nextSection === activeSection) {
        return;
      }

      if (activeSection && dirtySections.has(activeSection)) {
        setPendingSection(nextSection);
        return;
      }

      commitSectionChange(nextSection);
    },
    [activeSection, commitSectionChange, dirtySections],
  );

  const activeSectionDef =
    sections.find((s) => s.id === activeSection) ?? null;
  const pendingSectionDef =
    sections.find((s) => s.id === pendingSection) ?? null;

  // Operador comum sem permissão administrativa
  if (sections.length === 0 || !activeSection) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="panel space-y-4 p-6 sm:p-8">
          <h1 className="text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
            Configurações — {workspaceName}
          </h1>
          <p className="text-sm leading-6 text-(--secondary)">
            Você está conectado como operador do departamento{" "}
            <strong>{workspaceName}</strong>. Apenas administradores podem
            alterar configurações do sistema.
          </p>
          <div>
            <Link className="btn-primary inline-flex" href="/account">
              Ir para Minha Conta
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isWideSection =
    activeSection === "empresas" ||
    activeSection === "usuarios" ||
    activeSection === "monitoramento" ||
    activeSection === "auditoria";

  const headerSubtitle =
    activeSection === "sistema"
      ? "Configurações globais de infraestrutura e padrões fallback da plataforma."
      : activeSection === "empresas"
        ? "Cadastre e gerencie empresas, logotipos, CNPJs e seus respectivos departamentos."
        : activeSection === "usuarios"
          ? "Controle quem acessa o sistema, os perfis e o isolamento por empresa e departamento."
          : activeSection === "monitoramento"
            ? "Acompanhe entregas de webhooks, alertas operacionais e saúde das rotinas automáticas."
            : activeSection === "auditoria"
              ? "Consulte e exporte a trilha imutável de auditoria administrativa (LGPD)."
              : `Alterações nesta área aplicam-se ao contexto atual (${workspaceName}).`;

  return (
    <div className="space-y-6">
      {/* Cabeçalho do Hub de Configurações */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-(--border) pb-5">
        <div className="flex min-w-0 items-center gap-3.5">
          {workspaceLogoUrl ? (
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-(--border) bg-white p-1.5 shadow-xs">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                alt={`Logotipo de ${workspaceName}`}
                className="max-h-8 max-w-8 object-contain"
                src={workspaceLogoUrl}
              />
            </div>
          ) : (
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-(--border) bg-(--surface) shadow-xs">
              <span
                aria-hidden="true"
                className="size-4 rounded-full ring-4 ring-black/5"
                style={{
                  backgroundColor: workspaceBrandColor || "#4f46e5",
                }}
              />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
              Configurações
            </h1>
            <p className="mt-0.5 text-sm text-(--secondary)">
              {headerSubtitle}
            </p>
          </div>
        </div>
      </header>

      {/* Navegação mobile (< md) */}
      <div className="md:hidden">
        <label
          className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-(--tertiary)"
          htmlFor="settings-section-select"
        >
          Seção de configurações
        </label>
        <select
          className="field-input w-full font-semibold"
          id="settings-section-select"
          onChange={(event) => {
            const next = resolveAllowedSection(event.target.value);
            if (next) {
              requestSectionChange(next);
            }
          }}
          value={activeSection}
        >
          {groupedSections.map((group) => (
            <optgroup key={group.id} label={group.label.toUpperCase()}>
              {group.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                  {dirtySections.has(item.id)
                    ? " • alterações não salvas"
                    : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      {/* Layout em duas colunas no desktop */}
      <div className="md:grid md:grid-cols-[232px_minmax(0,1fr)] md:items-start md:gap-8">
        {/* Submenu lateral fixo à esquerda */}
        <aside
          aria-label="Navegação de configurações"
          className="hidden md:sticky md:top-24 md:block"
        >
          <nav className="space-y-6">
            {groupedSections.map((group) => (
              <div className="space-y-1.5" key={group.id}>
                <p className="px-3 text-xs font-semibold uppercase tracking-wider text-(--tertiary)">
                  {group.label}
                </p>
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const isSelected = activeSection === item.id;
                    const hasUnsaved = dirtySections.has(item.id);

                    return (
                      <button
                        aria-current={isSelected ? "page" : undefined}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold transition",
                          isSelected
                            ? "bg-(--accent-softer) text-(--accent-ink) ring-1 ring-(--accent)/25"
                            : "text-(--secondary) hover:bg-(--surface) hover:text-(--fg)",
                        )}
                        key={item.id}
                        onClick={() => requestSectionChange(item.id)}
                        type="button"
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon
                            aria-hidden="true"
                            className="size-4 shrink-0"
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {hasUnsaved ? (
                          <span
                            aria-label="Alterações não salvas"
                            className="size-2 shrink-0 rounded-full bg-amber-500"
                            title="Alterações não salvas"
                          />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </aside>

        {/* Área de conteúdo principal à direita */}
        <div
          className={cn(
            "min-w-0 space-y-6",
            isWideSection ? "max-w-5xl" : "max-w-3xl",
          )}
        >
          {dirtySections.size > 0 && !dirtySections.has(activeSection) ? (
            <div
              className="notice notice-warning flex flex-wrap items-center justify-between gap-2"
              role="status"
            >
              <p>
                Você ainda tem alterações não salvas em outra seção. Lembre-se
                de salvar antes de sair da página.
              </p>
            </div>
          ) : null}

          {/* GESTÃO: Empresas */}
          {activeSection === "empresas" && (canManageCompanies || isAdmin) ? (
            <CompaniesListClient
              initialCompanies={initialCompanies}
              isGlobalAdmin={isAdmin}
            />
          ) : null}

          {/* GESTÃO: Usuários e Perfis */}
          {activeSection === "usuarios" &&
          (canManageCompanies || isAdmin) &&
          initialUsersData ? (
            <UsersManagementClient
              currentUserId={currentUserId}
              initialActiveGlobalAdminCount={
                initialUsersData.activeGlobalAdminCount
              }
              initialCompanies={initialUsersData.manageableCompanies}
              initialUsers={initialUsersData.users}
              isGlobalAdmin={initialUsersData.isGlobalAdmin}
            />
          ) : null}

          {/* GESTÃO: Monitoramento e Alertas */}
          {activeSection === "monitoramento" &&
          (canManageCompanies || isAdmin) ? (
            <MonitoringAlertsPanel
              companies={initialCompanies}
              isGlobalAdmin={isAdmin}
            />
          ) : null}

          {/* GESTÃO: Auditoria (LGPD) */}
          {activeSection === "auditoria" &&
          (canManageCompanies || isAdmin) ? (
            <AuditLogsPanel companies={initialCompanies} />
          ) : null}

          {/* AUTOMAÇÃO & INTEGRAÇÕES: Motor de Âncoras */}
          {activeSection === "ancoras" && canManageDevelopers ? (
            <AnchorRulesPanel
              companyId={companyId}
              isGlobalAdmin={isAdmin}
              workspaceId={workspaceId}
              workspaceName={workspaceName}
            />
          ) : null}

          {/* AUTOMAÇÃO & INTEGRAÇÕES: Chaves de API */}
          {activeSection === "api-keys" && canManageDevelopers ? (
            <div className="space-y-4">
              <IntegrationsPanel
                mode="api-keys"
                onDirtyChange={setApiKeysDirty}
                workspaceName={workspaceName}
              />
            </div>
          ) : null}

          {/* AUTOMAÇÃO & INTEGRAÇÕES: Webhooks */}
          {activeSection === "webhooks" && canManageDevelopers ? (
            <div className="space-y-4">
              <IntegrationsPanel
                mode="webhooks"
                onDirtyChange={setWebhooksDirty}
                workspaceName={workspaceName}
              />
            </div>
          ) : null}

          {/* DEPARTAMENTO: Identidade & Marca + Canais de Envio */}
          {canManageSettings && initialWorkspaceSettings ? (
            <div
              className={
                activeSection === "identidade" || activeSection === "canais"
                  ? "space-y-6"
                  : "hidden"
              }
            >
              <WorkspaceSettingsPanel
                activeSection={
                  activeSection === "identidade" || activeSection === "canais"
                    ? activeSection
                    : "hidden"
                }
                initialSettings={initialWorkspaceSettings}
                onDirtySectionsChange={setDirtyWorkspaceSections}
                workspaceName={workspaceName}
              />
            </div>
          ) : null}

          {/* PLATAFORMA: Padrões Globais (exclusivo Administrador Geral) */}
          {isAdmin && initialOrganizationSettings ? (
            <div
              className={activeSection === "sistema" ? "space-y-6" : "hidden"}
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
      </div>

      {/* Confirmação de alterações não salvas ao trocar de seção */}
      <Dialog
        onOpenChange={(open) => {
          if (!open) {
            setPendingSection(null);
          }
        }}
        open={pendingSection !== null}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Alterações não salvas</DialogTitle>
            <DialogDescription>
              Você editou campos em{" "}
              <strong>{activeSectionDef?.label ?? "esta seção"}</strong> sem
              salvar. Deseja ir para{" "}
              <strong>{pendingSectionDef?.label ?? "a outra seção"}</strong>{" "}
              agora?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <ShellButton
              onClick={() => setPendingSection(null)}
              type="button"
              variant="secondary"
            >
              Continuar editando
            </ShellButton>
            <ShellButton
              onClick={() => {
                if (pendingSection) {
                  commitSectionChange(pendingSection);
                  setPendingSection(null);
                }
              }}
              type="button"
              variant="primary"
            >
              Trocar de seção
            </ShellButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
