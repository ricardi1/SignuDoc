"use client";

import { FileTextIcon } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Brand } from "@/components/layout/brand";
import { PublicLegalFooter } from "@/components/layout/public-legal-links";
import { FieldShell, ShellButton } from "@/components/shared/form-shell";
import { formatBrazilPhone, isValidBrazilPhone } from "@/lib/phone";
import { formatTaxId, isValidTaxId } from "@/lib/tax-id";

type PublicLinkFormProps = {
  slug: string;
  templateName: string;
};

export function PublicLinkForm({ slug, templateName }: PublicLinkFormProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [taxId, setTaxId] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (name.trim().length === 0) {
      setError("Informe seu nome completo.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Informe um endereço de e-mail válido.");
      return;
    }

    if (!isValidTaxId(taxId)) {
      setError("Informe um CPF ou CNPJ válido.");
      return;
    }

    if (phone.trim().length > 0 && !isValidBrazilPhone(phone)) {
      setError("Informe um número de WhatsApp válido com DDD.");
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch(
        `/api/public-links/${encodeURIComponent(slug)}`,
        {
          body: JSON.stringify({
            email: email.trim(),
            name: name.trim(),
            phone: phone.trim() || null,
            taxId: taxId.trim(),
          }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        redirectUrl?: string;
      } | null;

      if (!response.ok || !payload?.redirectUrl) {
        setError(
          payload?.error ??
            "Não foi possível iniciar a assinatura agora. Tente novamente.",
        );
        return;
      }

      window.location.assign(payload.redirectUrl);
    } catch {
      setError("Não foi possível iniciar a assinatura agora. Tente novamente.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header>
        <div className="page-width flex items-center py-4">
          <Brand href="/" />
        </div>
      </header>

      <main className="page-width flex flex-1 items-center justify-center py-10">
        <section
          className="panel w-full max-w-[540px] px-6 py-10 sm:px-10 sm:py-12"
          data-animate="enter"
        >
          <span
            aria-hidden="true"
            className="inline-flex size-14 items-center justify-center rounded-2xl bg-(--accent-soft) text-(--accent)"
          >
            <FileTextIcon className="size-6" strokeWidth={2.2} />
          </span>

          <h1 className="mt-6 text-[clamp(1.5rem,4vw,1.9rem)] font-extrabold leading-tight tracking-[-0.03em] text-(--fg)">
            {templateName}
          </h1>
          <p className="mt-2 text-sm leading-6 text-(--secondary)">
            Preencha seus dados abaixo para gerar e assinar este documento.
          </p>

          <form className="mt-7 grid gap-4" onSubmit={handleSubmit}>
            <FieldShell
              disabled={isSubmitting}
              label="Nome completo"
              name="public-signer-name"
              onChange={(event) => setName(event.target.value)}
              placeholder="Maria Silva"
              readOnly={false}
              type="text"
              value={name}
            />

            <FieldShell
              disabled={isSubmitting}
              label="E-mail"
              name="public-signer-email"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="maria@empresa.com.br"
              readOnly={false}
              type="email"
              value={email}
            />

            <FieldShell
              disabled={isSubmitting}
              label="CPF ou CNPJ"
              maxLength={18}
              name="public-signer-tax-id"
              onChange={(event) => setTaxId(formatTaxId(event.target.value))}
              placeholder="000.000.000-00 ou 00.000.000/0000-00"
              readOnly={false}
              type="text"
              value={taxId}
            />

            <FieldShell
              disabled={isSubmitting}
              label="WhatsApp (opcional)"
              maxLength={15}
              name="public-signer-phone"
              onChange={(event) =>
                setPhone(formatBrazilPhone(event.target.value))
              }
              placeholder="(11) 99999-9999"
              readOnly={false}
              type="text"
              value={phone}
            />

            {error ? (
              <p className="notice notice-danger text-sm" role="alert">
                {error}
              </p>
            ) : null}

            <div className="pt-2">
              <ShellButton
                className="w-full"
                loading={isSubmitting}
                type="submit"
              >
                Avançar para assinatura
              </ShellButton>
            </div>
          </form>
        </section>
      </main>

      <PublicLegalFooter />
    </div>
  );
}
