import type { Metadata } from "next";
import type { ReactNode } from "react";
import { connection } from "next/server";

import { BrandingProvider } from "@/components/layout/branding-provider";
import { getInstallMetadata } from "@/lib/install";
import { getBranding } from "@/lib/settings";
import { SIGNATURE_FONT_VARIABLES_CLASSNAME } from "@/lib/signature-fonts-loader";

export async function generateMetadata(): Promise<Metadata> {
  await connection();

  return getInstallMetadata();
}

// Signing pages carry the name of the organization that sent the document.
export default async function SigningLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  await connection();

  return (
    <div className={SIGNATURE_FONT_VARIABLES_CLASSNAME}>
      <BrandingProvider branding={await getBranding()}>
        {children}
      </BrandingProvider>
    </div>
  );
}
