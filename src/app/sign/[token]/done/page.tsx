import { BrandingProvider } from "@/components/layout/branding-provider";
import { SigningDoneShell } from "@/components/signing/signing-done-shell";
import { SigningStateScreen } from "@/components/signing/signing-state-screen";
import type { SigningWorkspaceBranding } from "@/components/signing/SigningTrustHeader";
import { brandPaletteVariables, buildBrandPalette } from "@/lib/brand-color";
import { getDb } from "@/lib/db/connection";
import { getPublicSigningContext } from "@/lib/signing-context";
import { getEffectiveWorkspaceSettings } from "@/lib/workspace-settings";

type SignDonePageProps = {
  params: Promise<{
    token: string;
  }>;
  searchParams?: Promise<{
    approved?: string | string[];
    status?: string | string[];
    title?: string | string[];
  }>;
};

export default async function SignDonePage({
  params,
  searchParams,
}: SignDonePageProps) {
  const [{ token }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams ?? Promise.resolve(undefined),
  ]);

  const status = Array.isArray(resolvedSearchParams?.status)
    ? resolvedSearchParams.status[0]
    : resolvedSearchParams?.status;

  const database = getDb();
  const publicContext = await getPublicSigningContext(token, database);
  const effective = await getEffectiveWorkspaceSettings(
    publicContext.workspaceId,
    database,
  );
  const palette = effective.branding.brandColor
    ? buildBrandPalette(effective.branding.brandColor)
    : null;
  const colorVars = palette ? brandPaletteVariables(palette) : undefined;

  const workspaceBranding: SigningWorkspaceBranding = {
    brandColor: effective.brandColor ?? effective.branding.brandColor ?? null,
    logoUrl: effective.logoUrl ?? effective.branding.logoUrl ?? null,
    organizationName:
      effective.organizationName ??
      effective.productName ??
      effective.branding.productName,
    privacyUrl: effective.privacyUrl ?? null,
    supportAddress: effective.supportAddress ?? null,
    termsUrl: effective.termsUrl ?? null,
  };

  if (status === "voided") {
    return (
      <BrandingProvider branding={effective.branding}>
        <div style={colorVars as React.CSSProperties | undefined}>
          <SigningStateScreen
            description="O remetente cancelou este documento. Nenhuma outra ação é necessária."
            supportAddress={workspaceBranding.supportAddress}
            title="Este envelope foi cancelado"
            variant="error"
            workspaceBranding={workspaceBranding}
          />
        </div>
      </BrandingProvider>
    );
  }

  if (status === "declined") {
    return (
      <BrandingProvider branding={effective.branding}>
        <div style={colorVars as React.CSSProperties | undefined}>
          <SigningStateScreen
            description="Um signatário recusou ou um aprovador rejeitou este documento. Nenhuma outra ação é necessária."
            supportAddress={workspaceBranding.supportAddress}
            title="Este envelope foi recusado"
            variant="error"
            workspaceBranding={workspaceBranding}
          />
        </div>
      </BrandingProvider>
    );
  }

  const envelopeTitleParam = Array.isArray(resolvedSearchParams?.title)
    ? resolvedSearchParams.title[0]
    : resolvedSearchParams?.title;

  return (
    <BrandingProvider branding={effective.branding}>
      <div style={colorVars as React.CSSProperties | undefined}>
        <SigningDoneShell
          approved={resolvedSearchParams?.approved === "1"}
          downloadUrl={publicContext.downloadUrl}
          envelopeTitle={envelopeTitleParam ?? publicContext.envelopeTitle}
          isCompleted={publicContext.envelopeStatus === "completed"}
          signers={publicContext.signers}
          workspaceBranding={workspaceBranding}
        />
      </div>
    </BrandingProvider>
  );
}
