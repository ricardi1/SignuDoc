import { redirect } from "next/navigation";

import { SettingsShell } from "@/components/settings/settings-shell";
import { accountClosureBlock } from "@/lib/account";
import { getAuthSession } from "@/lib/auth/server";
import { readSsoConfig } from "@/lib/auth/sso";
import { getSettings } from "@/lib/settings";
import { userHasPassword, usesTwoFactor } from "@/lib/sign-in-security";

export default async function AccountPage() {
  const session = await getAuthSession();

  if (!session) {
    redirect("/login");
  }

  const [settings, closureBlockedReason, hasPassword] = await Promise.all([
    getSettings(),
    accountClosureBlock(session.user).catch(() => null),
    userHasPassword(session.user.id),
  ]);
  const sso = readSsoConfig();

  return (
    <div className="mx-auto max-w-3xl">
      <SettingsShell
        closureBlockedReason={closureBlockedReason}
        initialProfile={{
          email: session.user.email,
          fullName: session.user.name,
        }}
        twoFactor={{
          enabled: usesTwoFactor(session.user),
          hasPassword,
          required: settings.requireTwoFactor,
          ssoProviderName: sso?.name ?? null,
        }}
      />
    </div>
  );
}
