import {
  CheckCircle2Icon,
  ClockIcon,
  DownloadIcon,
  ShieldCheckIcon,
} from "lucide-react";
import Link from "next/link";

import { Brand } from "@/components/layout/brand";
import { PublicLegalFooter } from "@/components/layout/public-legal-links";
import type { SigningWorkspaceBranding } from "@/components/signing/SigningTrustHeader";
import {
  DEFAULT_BRAND_COLOR,
  getContrastingTextColor,
  normalizeBrandColor,
} from "@/lib/brand-color";
import { getInitials } from "@/lib/initials";
import type { PublicSignerSummary } from "@/lib/signing-format";

const fallbackEnvelopeTitle = "este documento";

type SigningDoneShellProps = {
  /** An approver approved, rather than a signer signing. */
  approved?: boolean;
  /** Direct download URL for the finalized signed PDF (when 100% completed). */
  downloadUrl?: string | null;
  /** Shown inside another app's page, which carries on from here. */
  embedded?: boolean;
  envelopeTitle?: string | null;
  isCompleted?: boolean;
  signers?: PublicSignerSummary[];
  workspaceBranding?: SigningWorkspaceBranding;
};

export function SigningDoneShell({
  approved = false,
  downloadUrl = null,
  embedded = false,
  envelopeTitle,
  isCompleted = false,
  signers = [],
  workspaceBranding,
}: SigningDoneShellProps) {
  const resolvedEnvelopeTitle =
    envelopeTitle && envelopeTitle.trim().length > 0
      ? envelopeTitle.trim()
      : fallbackEnvelopeTitle;

  const brandHex =
    normalizeBrandColor(workspaceBranding?.brandColor) ?? DEFAULT_BRAND_COLOR;
  const brandTextColor = getContrastingTextColor(brandHex);

  const pendingSigners = signers.filter((s) => s.signedAt === null);
  const effectiveCompleted =
    isCompleted || (signers.length > 0 && pendingSigners.length === 0);
  const pendingNames = pendingSigners.map((s) => s.name).join(", ");

  return (
    <div className="flex min-h-screen flex-col bg-[#f5f6fa]">
      <header className="border-b border-(--border) bg-white/95">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-4 py-3.5 sm:px-6">
          {workspaceBranding ? (
            <>
              {workspaceBranding.logoUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  alt={workspaceBranding.organizationName}
                  className="max-h-8 max-w-[140px] object-contain"
                  src={workspaceBranding.logoUrl}
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold"
                  style={{
                    backgroundColor: brandHex,
                    color: brandTextColor,
                  }}
                >
                  {getInitials(workspaceBranding.organizationName, { max: 2 }) ||
                    "SD"}
                </span>
              )}
              <span className="truncate text-sm font-extrabold text-(--fg)">
                {workspaceBranding.organizationName}
              </span>
            </>
          ) : (
            <Brand href="/" />
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-xl flex-1 items-center justify-center px-4 py-10 sm:px-6">
        <section
          className="panel w-full rounded-3xl px-6 py-10 text-center shadow-sm sm:px-10 sm:py-12"
          data-animate="enter"
        >
          <div
            aria-hidden="true"
            className="mx-auto inline-flex size-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"
          >
            <CheckCircle2Icon className="size-9" />
          </div>

          <h1 className="mt-6 text-2xl font-extrabold tracking-[-0.03em] text-(--fg) sm:text-3xl">
            {effectiveCompleted
              ? approved
                ? "Documento aprovado e concluído"
                : "Contrato assinado com sucesso"
              : approved
                ? "Sua aprovação foi registrada"
                : "Sua assinatura foi registrada"}
          </h1>

          <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-(--secondary) sm:text-base">
            {effectiveCompleted ? (
              <>
                Todas as assinaturas de{" "}
                <strong className="text-(--fg)">
                  &ldquo;{resolvedEnvelopeTitle}&rdquo;
                </strong>{" "}
                foram concluídas. Uma cópia final foi enviada para o seu e-mail.
              </>
            ) : pendingNames ? (
              <>
                Sua {approved ? "aprovação" : "assinatura"} em{" "}
                <strong className="text-(--fg)">
                  &ldquo;{resolvedEnvelopeTitle}&rdquo;
                </strong>{" "}
                foi registrada. Assim que{" "}
                <strong className="text-(--fg)">{pendingNames}</strong> concluir
                a assinatura, enviaremos a cópia final para seu e-mail.
              </>
            ) : (
              <>
                Sua {approved ? "aprovação" : "assinatura"} foi registrada para{" "}
                <strong className="text-(--fg)">
                  &ldquo;{resolvedEnvelopeTitle}&rdquo;
                </strong>
                . Você receberá uma cópia por e-mail assim que todas as partes
                concluírem.
              </>
            )}
          </p>

          {/* Lista de signatários quando houver mais de 1 parte */}
          {signers.length > 1 ? (
            <div className="mt-6 rounded-2xl border border-(--border) bg-(--surface-subtle) p-4 text-left">
              <p className="text-xs font-bold uppercase tracking-wider text-(--tertiary)">
                Participantes ({signers.filter((s) => s.signedAt !== null).length}{" "}
                de {signers.length} concluídas)
              </p>
              <ul className="mt-2.5 space-y-2 text-sm">
                {signers.map((signer) => {
                  const done = signer.signedAt !== null;
                  return (
                    <li
                      className="flex items-center justify-between gap-2"
                      key={signer.id}
                    >
                      <span className="truncate font-semibold text-(--fg)">
                        {signer.name}
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          done
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {done ? (
                          <>
                            <CheckCircle2Icon className="size-3" />
                            Assinado
                          </>
                        ) : (
                          <>
                            <ClockIcon className="size-3" />
                            Aguardando
                          </>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          <div className="mt-7 flex flex-col items-center justify-center gap-3">
            {effectiveCompleted && downloadUrl ? (
              <a
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold shadow-sm transition hover:opacity-95 sm:w-auto"
                href={downloadUrl}
                style={{
                  backgroundColor: brandHex,
                  color: brandTextColor,
                }}
              >
                <DownloadIcon className="size-4" />
                Baixar documento assinado
              </a>
            ) : null}

            {!embedded ? (
              <Link
                className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-(--accent) underline underline-offset-4"
                href="/verify"
              >
                <ShieldCheckIcon className="size-4" />
                Página de Verificação de Autenticidade
              </Link>
            ) : null}

            {embedded ? null : (
              <p className="mt-2 inline-flex rounded-full bg-(--surface) px-4 py-1.5 text-xs font-semibold text-(--tertiary)">
                Você já pode fechar esta aba com segurança.
              </p>
            )}
          </div>
        </section>
      </main>

      <PublicLegalFooter />
    </div>
  );
}
