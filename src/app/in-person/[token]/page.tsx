import { cookies, headers } from "next/headers";

import { Brand } from "@/components/layout/brand";
import { ShellButton } from "@/components/shared/form-shell";
import { InPersonSigningShell } from "@/components/signing/in-person-signing-shell";
import { getDb } from "@/lib/db/connection";
import {
  getClientIpAddress,
  getRequestUserAgent,
} from "@/lib/security/request";
import { SIGNATURE_FONT_VARIABLES_CLASSNAME } from "@/lib/signature-fonts-loader";
import { verifiedMethodsFromCookies } from "@/lib/signer-checks";
import { getSigningPayloadForToken } from "@/lib/signing";

type InPersonPageProps = {
  params: Promise<{ token: string }>;
};

export default async function InPersonSigningPage({
  params,
}: InPersonPageProps) {
  const { token } = await params;

  try {
    const requestHeaders = await headers();
    const cookieStore = await cookies();
    const record = await getSigningPayloadForToken(token, {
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

    return (
      <div className={SIGNATURE_FONT_VARIABLES_CLASSNAME}>
        <InPersonSigningShell record={record} token={token} />
      </div>
    );
  } catch {
    return (
      <div className="flex min-h-screen flex-col bg-(--bg)">
        <header>
          <div className="page-width flex items-center py-5">
            <Brand />
          </div>
        </header>
        <main className="page-width flex flex-1 items-center justify-center py-10">
          <section className="panel w-full max-w-[520px] space-y-4 px-8 py-10 text-center">
            <h1 className="text-2xl font-extrabold text-(--fg)">
              Sessão presencial indisponível
            </h1>
            <p className="text-sm leading-6 text-(--secondary)">
              Esta sessão de assinatura presencial expirou ou já foi concluída.
            </p>
            <div className="pt-2">
              <ShellButton href="/dashboard">Voltar ao Painel</ShellButton>
            </div>
          </section>
        </main>
      </div>
    );
  }
}
