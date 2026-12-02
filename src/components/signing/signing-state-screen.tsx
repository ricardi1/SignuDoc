"use client";

import {
  AlertCircleIcon,
  CheckCircle2Icon,
  ClockIcon,
  DownloadIcon,
  MailIcon,
  ShieldCheckIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";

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

function formatPtBrDateTime(unixSeconds: number | null | undefined): string | null {
  if (!unixSeconds) {
    return null;
  }
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "America/Sao_Paulo",
    }).format(new Date(unixSeconds * 1000));
  } catch {
    return null;
  }
}

export function SigningStateScreen({
  description,
  downloadUrl = null,
  focusHeading = false,
  signedAt = null,
  signers = [],
  supportAddress = null,
  title,
  variant = "info",
  workspaceBranding,
}: {
  description: string;
  downloadUrl?: string | null;
  focusHeading?: boolean;
  signedAt?: number | null;
  signers?: PublicSignerSummary[];
  supportAddress?: string | null;
  title: string;
  variant?: "already-signed" | "completed" | "error" | "info";
  workspaceBranding?: SigningWorkspaceBranding;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (focusHeading) {
      headingRef.current?.focus();
    }
  }, [focusHeading]);

  const brandHex =
    normalizeBrandColor(workspaceBranding?.brandColor) ?? DEFAULT_BRAND_COLOR;
  const brandTextColor = getContrastingTextColor(brandHex);
  const signedAtFormatted = formatPtBrDateTime(signedAt);
  const isSuccess = variant === "already-signed" || variant === "completed";
  const pendingSigners = signers.filter((s) => s.signedAt === null);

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
          <span
            aria-hidden="true"
            className={`mx-auto inline-flex size-16 items-center justify-center rounded-full ${
              isSuccess
                ? "bg-emerald-100 text-emerald-700"
                : "bg-amber-100 text-amber-700"
            }`}
          >
            {isSuccess ? (
              <CheckCircle2Icon className="size-8" />
            ) : (
              <AlertCircleIcon className="size-8" />
            )}
          </span>

          <h1
            className="mt-6 text-2xl font-extrabold leading-tight tracking-[-0.03em] text-(--fg) outline-none sm:text-3xl"
            ref={headingRef}
            tabIndex={-1}
          >
            {title}
          </h1>

          <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-(--secondary) sm:text-base">
            {description}
          </p>

          {signedAtFormatted ? (
            <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-800 ring-1 ring-emerald-200">
              <CheckCircle2Icon className="size-3.5" />
              Assinatura registrada em {signedAtFormatted}
            </p>
          ) : null}

          {isSuccess && signers.length > 1 && pendingSigners.length > 0 ? (
            <div className="mt-6 rounded-2xl border border-(--border) bg-(--surface-subtle) p-4 text-left">
              <p className="text-xs font-bold uppercase tracking-wider text-(--tertiary)">
                Status das assinaturas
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
                            Pendente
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
            {downloadUrl ? (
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

            {isSuccess ? (
              <Link
                className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-(--accent) underline underline-offset-4"
                href="/verify"
              >
                <ShieldCheckIcon className="size-4" />
                Verificar autenticidade do documento
              </Link>
            ) : null}

            {!isSuccess && supportAddress ? (
              <a
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-(--border) bg-white px-5 text-sm font-bold text-(--fg) shadow-xs transition hover:bg-(--surface) sm:w-auto"
                href={`mailto:${supportAddress}`}
              >
                <MailIcon className="size-4 text-(--accent)" />
                Precisa de ajuda? Fale com o suporte
              </a>
            ) : null}
          </div>
        </section>
      </main>
      <PublicLegalFooter />
    </div>
  );
}
