"use client";

import { LockIcon, UsersIcon } from "lucide-react";

import {
  DEFAULT_BRAND_COLOR,
  getContrastingTextColor,
  normalizeBrandColor,
} from "@/lib/brand-color";
import { getInitials } from "@/lib/initials";

export type SigningWorkspaceBranding = {
  brandColor: string | null;
  logoUrl: string | null;
  organizationName: string;
  privacyUrl: string | null;
  supportAddress: string | null;
  termsUrl: string | null;
};

type SigningTrustHeaderProps = {
  branding: SigningWorkspaceBranding;
  documentTitle: string;
  signedCount?: number;
  signerName: string;
  signerRoleLabel: string;
  totalSigners?: number;
};

export function SigningTrustHeader({
  branding,
  documentTitle,
  signedCount = 0,
  signerName,
  signerRoleLabel,
  totalSigners = 1,
}: SigningTrustHeaderProps) {
  const brandHex =
    normalizeBrandColor(branding.brandColor) ?? DEFAULT_BRAND_COLOR;
  const brandTextColor = getContrastingTextColor(brandHex);
  const orgInitials = getInitials(branding.organizationName, { max: 2 }) || "SD";

  return (
    <header className="sticky top-0 z-20 border-b border-(--border) bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-2.5 px-4 py-3 sm:px-6">
        {/* Linha principal: Logo + Organização + Título + Selo de Segurança */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {branding.logoUrl ? (
              <div className="flex h-9 max-w-[130px] shrink-0 items-center rounded-lg border border-(--border) bg-white px-2 py-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  alt={branding.organizationName}
                  className="max-h-7 max-w-[110px] object-contain"
                  src={branding.logoUrl}
                />
              </div>
            ) : (
              <span
                aria-hidden="true"
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold shadow-xs"
                style={{
                  backgroundColor: brandHex,
                  color: brandTextColor,
                }}
              >
                {orgInitials}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-xs font-bold uppercase tracking-wide text-(--tertiary)">
                {branding.organizationName}
              </p>
              <h1 className="truncate text-sm font-extrabold text-(--fg) sm:text-base">
                {documentTitle}
              </h1>
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/90 px-2.5 py-1 text-[0.7rem] font-semibold text-emerald-800">
            <LockIcon aria-hidden="true" className="size-3 shrink-0" />
            <span className="hidden sm:inline">
              Assinatura eletrônica com registro de IP, data/hora e integridade
              SHA-256
            </span>
            <span className="sm:hidden">IP, data/hora e SHA-256</span>
          </div>
        </div>

        {/* Faixa de contexto do signatário + progresso multi-signatário */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-(--surface-subtle) px-3 py-2 text-xs">
          <p className="min-w-0 truncate text-(--secondary)">
            Você está assinando como{" "}
            <strong className="text-(--fg)">
              {signerRoleLabel} · {signerName}
            </strong>
          </p>

          {totalSigners > 1 ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white px-2.5 py-0.5 font-bold text-(--fg) ring-1 ring-(--border)">
              <UsersIcon aria-hidden="true" className="size-3 text-(--accent)" />
              {signedCount} de {totalSigners} assinaturas concluídas
            </span>
          ) : null}
        </div>
      </div>
    </header>
  );
}
