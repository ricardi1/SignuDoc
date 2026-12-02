import { Suspense } from "react";

import { SettingsTabs } from "@/components/settings/settings-tabs";
import { isAdminUser } from "@/lib/auth/admin";
import { accountClosureBlock } from "@/lib/account";
import { getAuthSession } from "@/lib/auth/server";
import { readSsoConfig } from "@/lib/auth/sso";
import { toOrganizationSettingsView } from "@/lib/organization-settings";
import {
  getSettings,
  readStoredSettings,
  resolveSettings,
} from "@/lib/settings";
import { userHasPassword, usesTwoFactor } from "@/lib/sign-in-security";
import { getUpdateStatus } from "@/lib/software-update";
import { resolveActiveWorkspaceFromCookies } from "@/lib/workspace-context";
import { getWorkspaceSettingsView } from "@/lib/workspace-settings";
import { canUserManageWorkspace, isAnyWorkspaceAdmin } from "@/lib/workspaces";

type SettingsPageProps = {
  searchParams: Promise<{ tab?: string | string[] }>;
};

export default async function SettingsPage({ searchParams }: SettingsPageProps) {
  const [session, resolvedSearchParams] = await Promise.all([
    getAuthSession(),
    searchParams,
  ]);
  const rawTab = resolvedSearchParams.tab;
  const initialTab = Array.isArray(rawTab) ? (rawTab[0] ?? null) : (rawTab ?? null);

  const [
    isAdmin,
    canManageWorkspaces,
    workspaceContext,
    settings,
    closureBlockedReason,
    hasPassword,
  ] = await Promise.all([
    session ? isAdminUser(session.user.id) : false,
    session ? isAnyWorkspaceAdmin(session.user.id) : false,
    session ? resolveActiveWorkspaceFromCookies(session.user.id) : null,
    getSettings(),
    session ? accountClosureBlock(session.user).catch(() => null) : null,
    session ? userHasPassword(session.user.id) : false,
  ]);
  const canManageActiveWorkspace =
    session && workspaceContext
      ? await canUserManageWorkspace(
          session.user.id,
          workspaceContext.activeWorkspace.id,
        )
      : false;
  const sso = readSsoConfig();
  const [initialOrganizationSettings, initialWorkspaceSettings] =
    await Promise.all([
      isAdmin
        ? readStoredSettings().then((stored) =>
            toOrganizationSettingsView(resolveSettings(stored)),
          )
        : null,
      session && canManageActiveWorkspace && workspaceContext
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
        closureBlockedReason={closureBlockedReason}
        initialOrganizationSettings={initialOrganizationSettings}
        initialProfile={{
          email: session?.user.email ?? "",
          fullName: session?.user.name ?? "",
        }}
        initialTab={initialTab}
        initialUpdateStatus={initialUpdateStatus}
        initialWorkspaceSettings={initialWorkspaceSettings}
        isAdmin={isAdmin}
        twoFactor={{
          enabled: session ? usesTwoFactor(session.user) : false,
          hasPassword,
          required: settings.requireTwoFactor,
          ssoProviderName: sso?.name ?? null,
        }}
        workspaceName={workspaceContext?.activeWorkspace.name ?? null}
      />
    </Suspense>
  );
}
