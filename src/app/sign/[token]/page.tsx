import { cookies, headers } from "next/headers";

import { BrandingProvider } from "@/components/layout/branding-provider";
import { SigningShell } from "@/components/signing/signing-shell";
import type { SigningWorkspaceBranding } from "@/components/signing/SigningTrustHeader";
import { brandPaletteVariables, buildBrandPalette } from "@/lib/brand-color";
import { getDb } from "@/lib/db/connection";
import {
  getClientIpAddress,
  getRequestUserAgent,
} from "@/lib/security/request";
import type { SigningVerificationState } from "@/lib/schemas/signing";
import { verifiedMethodsFromCookies } from "@/lib/signer-checks";
import {
  SigningAccessError,
  SigningVerificationRequiredError,
  getSigningPayloadForToken,
} from "@/lib/signing";
import { getPublicSigningContext } from "@/lib/signing-context";
import { getEffectiveWorkspaceSettings } from "@/lib/workspace-settings";

type SignPageProps = {
  params: Promise<{
    token: string;
  }>;
  searchParams: Promise<{ signatureProblem?: string | string[] }>;
};

const SIGNATURE_PROBLEMS = ["cancelled", "expired", "failed", "name"] as const;

export default async function SignPage({
  params,
  searchParams,
}: SignPageProps) {
  const { token } = await params;
  const { signatureProblem: problemParam } = await searchParams;
  const signatureProblem =
    SIGNATURE_PROBLEMS.find((problem) => problem === problemParam) ?? null;
  let initialState:
    | "already-signed"
    | "completed"
    | "declined"
    | "error"
    | "expired"
    | "voided"
    | undefined;
  let record: Awaited<ReturnType<typeof getSigningPayloadForToken>> | null =
    null;
  let verification: SigningVerificationState | null = null;

  const database = getDb();

  try {
    const requestHeaders = await headers();
    const cookieStore = await cookies();

    record = await getSigningPayloadForToken(token, {
      database,
      requestMeta: {
        ipAddress: getClientIpAddress(requestHeaders),
        userAgent: getRequestUserAgent(requestHeaders),
      },
      verifiedMethods: verifiedMethodsFromCookies(
        token,
        (name) => cookieStore.get(name)?.value,
      ),
    });
  } catch (error) {
    if (error instanceof SigningVerificationRequiredError) {
      verification = error.details;
    } else if (error instanceof SigningAccessError) {
      initialState = error.state;
    } else {
      initialState = "error";
    }
  }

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

  return (
    <BrandingProvider branding={effective.branding}>
      <div style={colorVars as React.CSSProperties | undefined}>
        <SigningShell
          currentSignerSignedAt={publicContext.currentSigner?.signedAt ?? null}
          downloadUrl={publicContext.downloadUrl}
          initialState={initialState}
          key={token}
          record={record ?? undefined}
          signatureProblem={signatureProblem}
          signedCount={publicContext.signedCount}
          signers={publicContext.signers}
          signerTaxId={publicContext.currentSigner?.taxId ?? null}
          token={token}
          totalSigners={publicContext.totalSigners}
          verification={verification ?? undefined}
          workspaceBranding={workspaceBranding}
        />
      </div>
    </BrandingProvider>
  );
}
