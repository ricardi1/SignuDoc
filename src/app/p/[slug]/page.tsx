import type { Metadata } from "next";

import { Brand } from "@/components/layout/brand";
import { PublicLegalFooter } from "@/components/layout/public-legal-links";
import { PublicLinkForm } from "@/components/public-links/public-link-form";
import { getDb } from "@/lib/db/connection";
import { getPublicLinkPageData } from "@/lib/public-links";

export const metadata: Metadata = {
  title: "Assinar documento",
};

type PublicLinkPageProps = {
  params: Promise<{ slug: string }>;
};

export default async function PublicLinkPage({ params }: PublicLinkPageProps) {
  const { slug } = await params;
  const data = await getPublicLinkPageData(slug, getDb());

  if (data.state === "active") {
    return <PublicLinkForm slug={data.slug} templateName={data.templateName} />;
  }

  const copyByState = {
    expired: {
      description:
        "O prazo de validade deste link público de assinatura já terminou.",
      title: "Este link expirou",
    },
    inactive: {
      description:
        "O remetente desativou temporariamente este link público de assinatura.",
      title: "Link temporariamente indisponível",
    },
    limit_reached: {
      description:
        "Este link atingiu o número máximo de preenchimentos permitido.",
      title: "Limite de assinaturas atingido",
    },
    not_found: {
      description:
        "Verifique se o endereço foi digitado corretamente ou solicite um novo link ao remetente.",
      title: "Link não encontrado",
    },
  }[data.state];

  return (
    <div className="flex min-h-screen flex-col">
      <header>
        <div className="page-width flex items-center py-4">
          <Brand href="/" />
        </div>
      </header>
      <main className="page-width flex flex-1 items-center justify-center py-10">
        <section className="panel w-full max-w-[520px] space-y-3 px-6 py-10 text-center sm:px-10 sm:py-12">
          <h1 className="text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
            {copyByState.title}
          </h1>
          <p className="text-sm leading-6 text-(--secondary)">
            {copyByState.description}
          </p>
        </section>
      </main>
      <PublicLegalFooter />
    </div>
  );
}
