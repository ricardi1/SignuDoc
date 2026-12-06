import type { Metadata } from "next";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { AppShell } from "@/components/layout/app-shell";
import { BrandingProvider } from "@/components/layout/branding-provider";
import { isAdminUser } from "@/lib/auth/admin";
import { getAuthSession } from "@/lib/auth/server";
import { buildBranding } from "@/lib/branding";
import { isAnyCompanyAdmin } from "@/lib/companies";
import { emailNeedsAttention } from "@/lib/email-status";
import { getInstallMetadata } from "@/lib/install";
import { getSettings } from "@/lib/settings";
import { needsTwoFactorSetup } from "@/lib/sign-in-security";
import { getUserAvatarUrl } from "@/lib/user-avatar";
import { resolveActiveWorkspaceFromCookies } from "@/lib/workspace-context";

export function generateMetadata(): Promise<Metadata> {
  return getInstallMetadata();
}

export default async function AuthenticatedAppLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const session = await getAuthSession();

  if (!session) {
    redirect("/login");
  }

  const [settings, isAdmin, canManageCompanies, workspaceContext, avatarUrl] =
    await Promise.all([
      getSettings(),
      isAdminUser(session.user.id),
      isAnyCompanyAdmin(session.user.id),
      resolveActiveWorkspaceFromCookies(session.user.id),
      getUserAvatarUrl(session.user.id),
    ]);

  // The install requires two-step sign-in and this person has not set it
  // up: nothing else until they have.
  if (await needsTwoFactorSetup(settings, session.user)) {
    redirect("/two-step-setup");
  }

  return (
    <BrandingProvider branding={buildBranding(settings)}>
      <AppShell
        activeWorkspace={workspaceContext.activeWorkspace}
        canManageCompanies={isAdmin || canManageCompanies}
        defaultBrandColor={settings.brandColor}
        isAdmin={isAdmin}
        // Only the administrator can do anything about email, so only the
        // administrator is told when it still needs setting up.
        showEmailSetupNotice={isAdmin && emailNeedsAttention(settings)}
        user={{
          avatarUrl,
          email: session.user.email,
          name: session.user.name,
        }}
        workspaces={workspaceContext.workspaces}
      >
        {children}
      </AppShell>
    </BrandingProvider>
  );
}
