import { IntegrationsPanel } from "@/components/settings/integrations-panel";
import { OrganizationSettings } from "@/components/settings/organization-settings";
import { SettingsShell } from "@/components/settings/settings-shell";
import { UpdatesPanel } from "@/components/settings/updates-panel";
import { WorkspacesPanel } from "@/components/settings/workspaces-panel";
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
import { canUserManageWorkspace, isAnyWorkspaceAdmin } from "@/lib/workspaces";

export default async function SettingsPage() {
  const session = await getAuthSession();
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
  const canManageActiveWorkspaceIntegrations =
    session && workspaceContext
      ? await canUserManageWorkspace(
          session.user.id,
          workspaceContext.activeWorkspace.id,
        )
      : false;
  const sso = readSsoConfig();

  return (
    <div className="space-y-8">
      <SettingsShell
        closureBlockedReason={closureBlockedReason}
        initialProfile={{
          email: session?.user.email ?? "",
          fullName: session?.user.name ?? "",
        }}
        twoFactor={{
          enabled: session ? usesTwoFactor(session.user) : false,
          hasPassword,
          required: settings.requireTwoFactor,
          ssoProviderName: sso?.name ?? null,
        }}
      />
      {canManageWorkspaces ? (
        <WorkspacesPanel isGlobalAdmin={isAdmin} />
      ) : null}
      {canManageActiveWorkspaceIntegrations && workspaceContext ? (
        <IntegrationsPanel
          workspaceName={workspaceContext.activeWorkspace.name}
        />
      ) : null}
      {isAdmin ? (
        <OrganizationSettings
          // Read fresh, not from the short-lived cache, so the form never
          // shows a value that was just replaced.
          initialSettings={toOrganizationSettingsView(
            resolveSettings(await readStoredSettings()),
          )}
        />
      ) : null}
      {isAdmin ? <UpdatesPanel initialStatus={getUpdateStatus(null)} /> : null}
    </div>
  );
}
