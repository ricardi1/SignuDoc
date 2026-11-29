import type { Metadata } from "next";

import { ContactForm } from "@/components/contact/contact-form";
import { PublicDocumentShell } from "@/components/layout/public-document-shell";
import { requireHostedMode } from "@/lib/hosted-pages";

export const metadata: Metadata = {
  description:
    "Entre em contato com o SignuDoc para suporte, dúvidas sobre privacidade, solicitações de acessibilidade ou questões jurídicas.",
  title: "Contato | SignuDoc",
};

export default async function ContactPage() {
  await requireHostedMode();

  return (
    <PublicDocumentShell
      description="Use o formulário abaixo para suporte ao produto, solicitações de privacidade, recursos de acessibilidade, avisos legais ou dúvidas sobre um documento enviado pelo SignuDoc."
      lastUpdated="23 de março de 2026"
      title="Contato"
    >
      <div className="mx-auto w-full max-w-[52rem]">
        <ContactForm />
      </div>
    </PublicDocumentShell>
  );
}
