// What the Two-step sign-in panel in Settings shows for an account. Kept
// apart from the React component so every account kind (password-only,
// SSO-only, and accounts with both) can be tested without a browser.

export type TwoFactorPanelInput = {
  enabled: boolean;
  /** Whether the account has a password stored here (credential account). */
  hasPassword: boolean;
  productName: string;
  /** Whether the organization requires two-step sign-in for password accounts. */
  required: boolean;
  /** Configured identity provider name (SSO_NAME), if any. */
  ssoProviderName?: string | null;
};

export type TwoFactorPanelView =
  | {
      canDisable: false;
      canManage: false;
      description: string;
      mode: "sso-only";
      statusLabel: string;
      statusTone: "neutral";
    }
  | {
      canDisable: boolean;
      canManage: true;
      description: string;
      mode: "password";
      statusLabel: string;
      statusTone: "neutral" | "success";
    };

function formatSsoProviderQualifier(
  ssoProviderName: string | null | undefined,
): string {
  const trimmed = ssoProviderName?.trim() ?? "";

  if (trimmed.length === 0 || trimmed.toLowerCase() === "single sign-on") {
    return "";
  }

  return ` (${trimmed})`;
}

/**
 * Decides the badge, copy and controls for the Two-step sign-in panel.
 *
 * Two-step sign-in here protects password sign-in and requires the account's
 * password to turn on, change or turn off. An account with no password here
 * signs in through the organization's identity provider, which handles its
 * own second step and is exempt from the organization's password two-step
 * sign-in requirement.
 */
export function describeTwoFactorPanel({
  enabled,
  hasPassword,
  productName,
  required,
  ssoProviderName,
}: TwoFactorPanelInput): TwoFactorPanelView {
  if (!hasPassword) {
    const providerQualifier = formatSsoProviderQualifier(ssoProviderName);
    const requirementNote = required
      ? " A exigência de autenticação em duas etapas da organização aplica-se apenas a contas com senha, portanto não se aplica a esta conta."
      : "";

    return {
      canDisable: false,
      canManage: false,
      description: `Esta conta entra com logon único${providerQualifier} e não possui senha no ${productName}. A autenticação em duas etapas é gerenciada pelo seu provedor de identidade em vez de aqui.${requirementNote}`,
      mode: "sso-only",
      statusLabel: "Gerenciado pelo provedor de identidade",
      statusTone: "neutral",
    };
  }

  return {
    canDisable: enabled && !required,
    canManage: true,
    description: `Após sua senha, o ${productName} solicita um código de 6 dígitos de um aplicativo autenticador no seu celular, como 1Password, Google Authenticator ou Microsoft Authenticator. Mesmo que alguém descubra sua senha, ainda não conseguirá entrar.${required ? " Sua organização exige isso." : ""}`,
    mode: "password",
    statusLabel: enabled ? "Ativado" : "Desativado",
    statusTone: enabled ? "success" : "neutral",
  };
}
