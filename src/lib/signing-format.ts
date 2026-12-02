export type PublicSignerSummary = {
  id: string;
  name: string;
  role: string;
  signedAt: number | null;
  signOrder: number;
};

export type SigningWorkspaceBranding = {
  brandColor: string | null;
  logoUrl: string | null;
  organizationName: string;
  privacyUrl: string | null;
  supportAddress: string | null;
  termsUrl: string | null;
};

export function formatSignerRoleLabel(role: string | null | undefined): string {
  switch (role) {
    case "approver":
      return "Aprovador";
    case "witness":
      return "Testemunha";
    default:
      return "Signatário";
  }
}

export function formatTaxIdDisplay(
  taxId: string | null | undefined,
): string | null {
  if (!taxId) {
    return null;
  }
  const digits = taxId.replace(/\D/g, "");
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  }
  if (digits.length === 14) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
  }
  return taxId.trim() || null;
}
