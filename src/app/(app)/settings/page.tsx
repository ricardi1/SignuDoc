import { redirect } from "next/navigation";
import { Suspense } from "react";

import { SettingsTabs } from "@/components/settings/settings-tabs";
import { isAdminUser } from "@/lib/auth/admin";
import { getAuthSession } from "@/lib/auth/server";
import { toOrganizationSettingsView } from "@/lib/organization-settings";
import {
  getSettings,
  readStoredSettings,
  resolveSettings,
} from "@/lib/settings";
import {
  isAccountSettingsAlias,
  isGlobalSettingsAlias,
  normalizeSettingsSection,
} from "@/lib/settings-navigation";
import { getUpdateStatus } from "@/lib/software-update";
import { resolveActiveWorkspaceFromCookies } from "@/lib/workspace-context";
import { getUserWorkspacePermissions } from "@/lib/workspace-rbac";
import { getWorkspaceSettingsView } from "@/lib/workspace-settings";
import { canUserManageWorkspace, isAnyWorkspaceAdmin } from "@/lib/workspaces";

type SettingsPageProps = {
  searchParams: Promise<{
    section?: string | string[];
    tab?: string | string[];
  }>;
};

function firstParam(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

export default async function SettingsPage({ searchParams }: SettingsPageProps) {
  const [session, resolvedSearchParams] = await Promise.all([
    getAuthSession(),
    searchParams,
  ]);

  if (!session) {
    redirect("/login");
  }

  const rawSection =
    firstParam(resolvedSearchParams.section) ??
    firstParam(resolvedSearchParams.tab);

  // Redireciona rotas legadas de conta pessoal (?tab=conta, ?tab=account) para /account
  if (isAccountSettingsAlias(rawSection)) {
    redirect("/account");
  }

  // Redireciona rotas legadas de empresas/departamentos para a área dedicada /empresas
  if (normalizeSettingsSection(rawSection) === "empresas") {
    redirect("/empresas");
  }

  const [isAdmin, canManageWorkspaces, workspaceContext, globalSettings] =
    await Promise.all([
      isAdminUser(session.user.id),
      isAnyWorkspaceAdmin(session.user.id),
      resolveActiveWorkspaceFromCookies(session.user.id),
      getSettings(),
    ]);

  // Proteção server-side: impede que não-super-admins acessem diretamente a seção global
  if (isGlobalSettingsAlias(rawSection) && !isAdmin) {
    redirect("/settings");
  }

  const [canManageActiveWorkspace, userPermissionSet] = await Promise.all([
    canUserManageWorkspace(session.user.id, workspaceContext.activeWorkspace.id),
    getUserWorkspacePermissions(
      session.user.id,
      workspaceContext.activeWorkspace.id,
    ),
  ]);
  const userPermissions = Array.from(userPermissionSet);

  const [initialOrganizationSettings, initialWorkspaceSettings] =
    await Promise.all([
      isAdmin
        ? readStoredSettings().then((stored) =>
            toOrganizationSettingsView(resolveSettings(stored)),
          )
        : null,
      canManageActiveWorkspace
        ? getWorkspaceSettingsView(
            session.user.id,
            workspaceContext.activeWorkspace.id,
          ).catch(() => null)
        : null,
    ]);
  const initialUpdateStatus = isAdmin ? getUpdateStatus(null) : null;

  return (
    <Suspense fallback={null}>
      <SettingsTabs
        canManageActiveWorkspace={canManageActiveWorkspace}
        canManageWorkspaces={canManageWorkspaces}
        companyId={workspaceContext.activeWorkspace.companyId ?? null}
        initialOrganizationSettings={initialOrganizationSettings}
        initialSection={rawSection}
        initialUpdateStatus={initialUpdateStatus}
        initialWorkspaceSettings={initialWorkspaceSettings}
        isAdmin={isAdmin}
        userPermissions={userPermissions}
        workspaceBrandColor={
          workspaceContext.activeWorkspace.brandColor ??
          globalSettings.brandColor ??
          null
        }
        workspaceId={workspaceContext.activeWorkspace.id}
        workspaceLogoUrl={workspaceContext.activeWorkspace.logoUrl ?? null}
        workspaceName={workspaceContext.activeWorkspace.name}
      />
    </Suspense>
  );
}
