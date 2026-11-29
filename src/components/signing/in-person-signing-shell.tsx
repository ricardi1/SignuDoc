"use client";

import { CheckCircle2Icon, TabletSmartphoneIcon } from "lucide-react";
import { useState } from "react";

import { Brand } from "@/components/layout/brand";
import { ShellButton } from "@/components/shared/form-shell";
import { SigningLiveShell } from "@/components/signing/signing-live-shell";
import type { SigningPayload } from "@/lib/schemas/signing";

type InPersonSigningShellProps = {
  record: SigningPayload;
  token: string;
};

export function InPersonSigningShell({
  record,
}: Omit<InPersonSigningShellProps, "token"> & { token?: string }) {
  const [phase, setPhase] = useState<"done" | "handoff" | "signing">("handoff");

  if (phase === "handoff") {
    return (
      <div className="flex min-h-screen flex-col bg-(--bg)">
        <header>
          <div className="page-width flex items-center justify-between py-5">
            <Brand />
            <span className="pill pill-accent">Modo Presencial</span>
          </div>
        </header>
        <main className="page-width flex flex-1 items-center justify-center py-10">
          <section
            className="panel w-full max-w-[560px] space-y-6 px-8 py-12 text-center sm:px-12"
            data-animate="enter"
          >
            <span
              aria-hidden="true"
              className="mx-auto inline-flex size-16 items-center justify-center rounded-2xl bg-(--accent-soft) text-(--accent)"
            >
              <TabletSmartphoneIcon className="size-8" strokeWidth={2} />
            </span>

            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-(--accent)">
                Passagem de dispositivo
              </p>
              <h1 className="text-[clamp(1.5rem,4vw,2rem)] font-extrabold leading-tight tracking-[-0.03em] text-(--fg)">
                Entregue o dispositivo para {record.signer.name}
              </h1>
              <p className="text-sm leading-6 text-(--secondary)">
                Documento: <strong>{record.envelopeTitle}</strong>
              </p>
            </div>

            <div className="pt-2">
              <ShellButton
                className="min-h-12 w-full text-base"
                onClick={() => setPhase("signing")}
              >
                Iniciar Assinatura
              </ShellButton>
            </div>
          </section>
        </main>
      </div>
    );
  }

  if (phase === "done") {
    return (
      <div className="flex min-h-screen flex-col bg-(--bg)">
        <header>
          <div className="page-width flex items-center justify-between py-5">
            <Brand />
            <span className="pill pill-success">Assinatura concluída</span>
          </div>
        </header>
        <main className="page-width flex flex-1 items-center justify-center py-10">
          <section
            className="panel w-full max-w-[560px] space-y-6 px-8 py-12 text-center sm:px-12"
            data-animate="enter"
          >
            <span
              aria-hidden="true"
              className="mx-auto inline-flex size-16 items-center justify-center rounded-2xl bg-(--success-soft) text-(--success)"
            >
              <CheckCircle2Icon className="size-8" strokeWidth={2.2} />
            </span>

            <div className="space-y-2">
              <h1 className="text-[clamp(1.5rem,4vw,2rem)] font-extrabold leading-tight tracking-[-0.03em] text-(--fg)">
                Assinatura concluída!
              </h1>
              <p className="text-base leading-7 text-(--secondary)">
                Por favor, devolva o dispositivo ao atendente.
              </p>
            </div>

            <div className="pt-2">
              <ShellButton
                className="min-h-12 w-full text-base"
                href={`/envelopes/${record.envelopeId}`}
              >
                Voltar ao Painel
              </ShellButton>
            </div>
          </section>
        </main>
      </div>
    );
  }

  return (
    <SigningLiveShell onComplete={() => setPhase("done")} record={record} />
  );
}
