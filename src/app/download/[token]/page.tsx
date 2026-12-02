import type { Metadata } from "next";

import { BrandingProvider } from "@/components/layout/branding-provider";
import { PublicDocumentShell } from "@/components/layout/public-document-shell";
import { RenewDownloadButton } from "@/components/downloads/renew-download-button";
import { brandPaletteVariables, buildBrandPalette } from "@/lib/brand-color";
import { getDb, queryOne } from "@/lib/db/connection";
import { hashOpaqueToken } from "@/lib/services/opaque-tokens";
import { getEffectiveWorkspaceSettings } from "@/lib/workspace-settings";

export const metadata: Metadata = {
  robots: { follow: false, index: false },
  title: "Link de download expirado",
};

type ExpiredDownloadPageProps = {
  params: Promise<{ token: string }>;
};

export default async function ExpiredDownloadPage({
  params,
}: ExpiredDownloadPageProps) {
  const { token } = await params;
  const database = getDb();
  let workspaceId: string | null = null;

  try {
    const row = await queryOne<{ workspaceId: string | null }>(
      database,
      `
        SELECT e.workspace_id AS "workspaceId"
        FROM recipient_download_tokens t
        JOIN envelopes e ON e.id = t.envelope_id
        WHERE t.token_hash = $1
        LIMIT 1
      `,
      [hashOpaqueToken(token)],
    );
    workspaceId = row?.workspaceId ?? null;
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
        <PublicDocumentShell
          description="Os links de download funcionam por tempo limitado. Você pode solicitar o envio de novos links para o endereço de e-mail para o qual este documento foi enviado."
          title="Este link de download expirou"
        >
          <div className="mx-auto w-full max-w-[52rem]">
            <RenewDownloadButton token={token} />
          </div>
        </PublicDocumentShell>
      </div>
    </BrandingProvider>
  );
}
