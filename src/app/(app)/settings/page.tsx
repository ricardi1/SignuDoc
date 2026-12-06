import { redirect } from "next/navigation";
import { Suspense } from "react";

import { SettingsTabs } from "@/components/settings/settings-tabs";
import { isAdminUser } from "@/lib/auth/admin";
import { getAuthSession } from "@/lib/auth/server";
import {
  isAnyCompanyAdmin,
  listCompaniesWithStatsForUser,
} from "@/lib/companies";
import { toOrganizationSettingsView } from "@/lib/organization-settings";
import {
  getSettings,
  readStoredSettings,
  resolveSettings,
} from "@/lib/settings";
import {
  isAccountSettingsAlias,
  isGlobalSettingsAlias,
} from "@/lib/settings-navigation";
import { getUpdateStatus } from "@/lib/software-update";
import { listManagedUsersForActor } from "@/lib/users-management";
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

  const [
    isAdmin,
    isCompanyAdmin,
    canManageWorkspaces,
    workspaceContext,
    globalSettings,
  ] = await Promise.all([
    isAdminUser(session.user.id),
    isAnyCompanyAdmin(session.user.id),
    isAnyWorkspaceAdmin(session.user.id),
    resolveActiveWorkspaceFromCookies(session.user.id),
    getSettings(),
  ]);

  const canManageCompanies = isAdmin || isCompanyAdmin;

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

  const [
    initialOrganizationSettings,
    initialWorkspaceSettings,
    initialCompanies,
    initialUsersData,
  ] = await Promise.all([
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
    canManageCompanies
      ? listCompaniesWithStatsForUser(session.user.id).catch(() => [])
      : [],
    canManageCompanies
      ? listManagedUsersForActor(session.user.id).catch(() => null)
      : null,
  ]);
  const initialUpdateStatus = isAdmin ? getUpdateStatus(null) : null;

  return (
    <Suspense fallback={null}>
      <SettingsTabs
        canManageActiveWorkspace={canManageActiveWorkspace}
        canManageCompanies={canManageCompanies}
        canManageWorkspaces={canManageWorkspaces}
        companyId={workspaceContext.activeWorkspace.companyId ?? null}
        currentUserId={session.user.id}
        initialCompanies={initialCompanies}
        initialOrganizationSettings={initialOrganizationSettings}
        initialSection={rawSection}
        initialUpdateStatus={initialUpdateStatus}
        initialUsersData={initialUsersData}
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
