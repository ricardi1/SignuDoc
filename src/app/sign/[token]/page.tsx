import { cookies, headers } from "next/headers";

import { BrandingProvider } from "@/components/layout/branding-provider";
import { SigningShell } from "@/components/signing/signing-shell";
import { brandPaletteVariables, buildBrandPalette } from "@/lib/brand-color";
import { getDb, queryOne } from "@/lib/db/connection";
import {
  getClientIpAddress,
  getRequestUserAgent,
} from "@/lib/security/request";
import type { SigningVerificationState } from "@/lib/schemas/signing";
import { hashOpaqueToken } from "@/lib/services/opaque-tokens";
import { verifiedMethodsFromCookies } from "@/lib/signer-checks";
import {
  SigningAccessError,
  SigningVerificationRequiredError,
  getSigningPayloadForToken,
} from "@/lib/signing";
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

  try {
    const requestHeaders = await headers();
    const cookieStore = await cookies();

    record = await getSigningPayloadForToken(token, {
      database: getDb(),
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

  const database = getDb();
  let workspaceId: string | null = null;

  try {
    const tokenRow = await queryOne<{ workspaceId: string | null }>(
      database,
      `
        SELECT e.workspace_id AS "workspaceId"
        FROM signers s
        JOIN envelopes e ON e.id = s.envelope_id
        WHERE s.signing_token_hash = $1
        LIMIT 1
      `,
      [hashOpaqueToken(token)],
    );
    workspaceId = tokenRow?.workspaceId ?? null;
  } catch {
    workspaceId = null;
  }

  const effective = await getEffectiveWorkspaceSettings(workspaceId, database);
  const palette = effective.branding.brandColor
    ? buildBrandPalette(effective.branding.brandColor)
    : null;
  const colorVars = palette ? brandPaletteVariables(palette) : undefined;

  return (
    <BrandingProvider branding={effective.branding}>
      <div style={colorVars as React.CSSProperties | undefined}>
        <SigningShell
          initialState={initialState}
          key={token}
          record={record ?? undefined}
          signatureProblem={signatureProblem}
          token={token}
          verification={verification ?? undefined}
        />
      </div>
    </BrandingProvider>
  );
}
