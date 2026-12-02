"use client";

import { FileText, Mail, ShieldCheck } from "lucide-react";
import { useState } from "react";

import { DEFAULT_BRAND_COLOR, normalizeBrandColor } from "@/lib/brand-color";
import { cn } from "@/lib/cn";

type PreviewMode = "email" | "signing";

export type BrandingLivePreviewProps = {
  brandColor: string;
  consentDisclosure: string;
  globalDefaults: {
    brandColor: string;
    consentDisclosure: string;
    defaultConsentDisclosure: string;
    logoUrl: string | null;
    organizationName: string;
    privacyUrl: string;
    senderAddress: string;
    supportAddress: string;
    termsUrl: string;
  };
  isDirty: boolean;
  logoPreviewUrl: string | null;
  organizationName: string;
  privacyUrl: string;
  senderAddress: string;
  supportAddress: string;
  termsUrl: string;
};

/**
 * Computes WCAG relative luminance of a #rrggbb hex color and returns
 * a high-contrast foreground color (#ffffff or #0f172a).
 */
function getContrastTextColor(hex: string): "#0f172a" | "#ffffff" {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;

  const toLinear = (channel: number) =>
    channel <= 0.03928
      ? channel / 12.92
      : Math.pow((channel + 0.055) / 1.055, 2.4);

  const luminance =
    0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

  return luminance > 0.42 ? "#0f172a" : "#ffffff";
}

function getInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0);
  if (words.length === 0) {
    return "SD";
  }
  if (words.length === 1) {
    return words[0]!.slice(0, 2).toUpperCase();
  }
  return `${words[0]![0] ?? ""}${words[words.length - 1]![0] ?? ""}`.toUpperCase();
}

function summarizeDisclosure(raw: string): string {
  const plain = raw
    .replace(/^##\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= 165) {
    return plain;
  }
  return `${plain.slice(0, 162).trimEnd()}…`;
}

export function BrandingLivePreview({
  brandColor,
  consentDisclosure,
  globalDefaults,
  isDirty,
  logoPreviewUrl,
  organizationName,
  privacyUrl,
  senderAddress,
  supportAddress,
  termsUrl,
}: BrandingLivePreviewProps) {
  const [mode, setMode] = useState<PreviewMode>("signing");

  const effectiveOrgName =
    organizationName.trim() ||
    globalDefaults.organizationName.trim() ||
    "SignuDoc";
  const effectiveBrandColor =
    normalizeBrandColor(brandColor) ??
    normalizeBrandColor(globalDefaults.brandColor) ??
    DEFAULT_BRAND_COLOR;
  const contrastText = getContrastTextColor(effectiveBrandColor);
  const effectiveLogo = logoPreviewUrl ?? globalDefaults.logoUrl;
  const effectiveSender =
    senderAddress.trim() ||
    globalDefaults.senderAddress.trim() ||
    "assinaturas@empresa.com.br";
  const effectiveSupport =
    supportAddress.trim() ||
    globalDefaults.supportAddress.trim() ||
    "suporte@empresa.com.br";
  const effectiveTermsUrl = termsUrl.trim() || globalDefaults.termsUrl.trim();
  const effectivePrivacyUrl =
    privacyUrl.trim() || globalDefaults.privacyUrl.trim();
  const effectiveConsentRaw =
    consentDisclosure.trim() ||
    globalDefaults.consentDisclosure.trim() ||
    globalDefaults.defaultConsentDisclosure;
  const consentSnippet = summarizeDisclosure(
    effectiveConsentRaw
      .replaceAll("{sender}", effectiveOrgName)
      .replaceAll("{contact}", effectiveSupport),
  );
  const initials = getInitials(effectiveOrgName);

  return (
    <aside
      aria-label="Pré-visualização da identidade visual"
      className="panel space-y-4 p-5 lg:sticky lg:top-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-xs font-bold uppercase tracking-wider text-(--tertiary)">
            Preview em tempo real
          </p>
          <p className="text-xs text-(--secondary)">
            Veja como os signatários enxergam sua marca.
          </p>
        </div>
        {isDirty ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-[0.7rem] font-semibold text-amber-700 dark:text-amber-300">
            <span className="size-1.5 rounded-full bg-amber-500" />
            Pré-visualização — não salvo
          </span>
        ) : null}
      </div>

      {/* Seletor segmentado */}
      <div
        aria-label="Modo de pré-visualização"
        className="grid grid-cols-2 gap-1 rounded-xl bg-(--surface) p-1"
        role="tablist"
      >
        <button
          aria-selected={mode === "signing"}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition",
            mode === "signing"
              ? "bg-(--paper) text-(--fg) shadow-xs"
              : "text-(--secondary) hover:text-(--fg)",
          )}
          onClick={() => setMode("signing")}
          role="tab"
          type="button"
        >
          <FileText aria-hidden="true" className="size-3.5" />
          Tela de Assinatura
        </button>
        <button
          aria-selected={mode === "email"}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition",
            mode === "email"
              ? "bg-(--paper) text-(--fg) shadow-xs"
              : "text-(--secondary) hover:text-(--fg)",
          )}
          onClick={() => setMode("email")}
          role="tab"
          type="button"
        >
          <Mail aria-hidden="true" className="size-3.5" />
          E-mail de Notificação
        </button>
      </div>

      {mode === "signing" ? (
        <div className="overflow-hidden rounded-2xl border border-(--border) bg-(--paper) shadow-sm">
          {/* Barra superior na cor da marca */}
          <div
            className="h-1.5 w-full"
            style={{ backgroundColor: effectiveBrandColor }}
          />

          {/* Cabeçalho da tela de assinatura */}
          <div className="flex items-center justify-between gap-2 border-b border-(--border) px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              {effectiveLogo ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  alt={effectiveOrgName}
                  className="h-7 max-w-28 object-contain"
                  src={effectiveLogo}
                />
              ) : (
                <span
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-[0.7rem] font-extrabold"
                  style={{
                    backgroundColor: effectiveBrandColor,
                    color: contrastText,
                  }}
                >
                  {initials}
                </span>
              )}
              <span className="truncate text-xs font-bold text-(--fg)">
                {effectiveOrgName}
              </span>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-(--surface) px-2 py-0.5 text-[0.65rem] font-semibold text-(--secondary)">
              <ShieldCheck aria-hidden="true" className="size-3" />
              /sign/•••
            </span>
          </div>

          {/* Conteúdo simulado */}
          <div className="space-y-3.5 p-4">
            <div className="rounded-xl border border-(--border) bg-(--surface)/60 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <p className="truncate text-xs font-bold text-(--fg)">
                    Contrato de Prestação de Serviços — 2026
                  </p>
                  <p className="text-[0.7rem] text-(--secondary)">
                    Enviado por {effectiveOrgName} • 3 páginas
                  </p>
                </div>
                <span
                  className="shrink-0 rounded-full px-2 py-0.5 text-[0.65rem] font-bold"
                  style={{
                    backgroundColor: `${effectiveBrandColor}20`,
                    color: effectiveBrandColor,
                  }}
                >
                  Aguardando
                </span>
              </div>
              <div className="mt-2.5 space-y-1.5">
                <div className="h-1.5 w-5/6 rounded-full bg-(--border)/70" />
                <div className="h-1.5 w-2/3 rounded-full bg-(--border)/50" />
              </div>
            </div>

            {/* Trecho de consentimento */}
            <div className="space-y-1 rounded-xl border border-(--border)/80 bg-(--paper) p-3">
              <p className="text-[0.65rem] font-bold uppercase tracking-wide text-(--tertiary)">
                Termo de consentimento
              </p>
              <p className="text-[0.72rem] leading-relaxed text-(--secondary)">
                {consentSnippet}
              </p>
            </div>

            {/* Botão principal */}
            <button
              className="w-full cursor-default rounded-xl px-4 py-2.5 text-xs font-bold shadow-xs transition"
              style={{
                backgroundColor: effectiveBrandColor,
                color: contrastText,
              }}
              tabIndex={-1}
              type="button"
            >
              Assinar documento
            </button>

            {/* Links legais */}
            <div className="flex flex-wrap items-center justify-center gap-3 border-t border-(--border)/70 pt-2.5 text-[0.68rem] text-(--tertiary)">
              <span
                className="underline decoration-dotted underline-offset-2"
                title={effectiveTermsUrl || "Termos padrão do SignuDoc"}
              >
                Termos de Uso
              </span>
              <span>•</span>
              <span
                className="underline decoration-dotted underline-offset-2"
                title={effectivePrivacyUrl || "Política padrão do SignuDoc"}
              >
                Política de Privacidade
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-(--border) bg-(--paper) shadow-sm">
          {/* Cabeçalho simulado de caixa de entrada */}
          <div className="space-y-1 border-b border-(--border) bg-(--surface)/70 px-4 py-2.5 text-[0.7rem]">
            <p className="truncate text-(--secondary)">
              <span className="font-semibold text-(--fg)">De:</span>{" "}
              {effectiveOrgName} &lt;{effectiveSender}&gt;
            </p>
            <p className="truncate text-(--secondary)">
              <span className="font-semibold text-(--fg)">Assunto:</span>{" "}
              {effectiveOrgName} solicitou sua assinatura em &ldquo;Contrato de
              Prestação de Serviços — 2026&rdquo;
            </p>
          </div>

          {/* Barra superior na cor da marca */}
          <div
            className="h-1.5 w-full"
            style={{ backgroundColor: effectiveBrandColor }}
          />

          {/* Corpo do e-mail */}
          <div className="space-y-3.5 p-4">
            <div className="flex items-center gap-2.5">
              {effectiveLogo ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  alt={effectiveOrgName}
                  className="h-7 max-w-28 object-contain"
                  src={effectiveLogo}
                />
              ) : (
                <span
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-[0.7rem] font-extrabold"
                  style={{
                    backgroundColor: effectiveBrandColor,
                    color: contrastText,
                  }}
                >
                  {initials}
                </span>
              )}
              <span className="truncate text-xs font-bold text-(--fg)">
                {effectiveOrgName}
              </span>
            </div>

            <div className="space-y-1.5 text-xs leading-5 text-(--secondary)">
              <p className="font-semibold text-(--fg)">
                Você recebeu um documento para assinatura eletrônica
              </p>
              <p>
                {effectiveOrgName} enviou{" "}
                <strong className="text-(--fg)">
                  Contrato de Prestação de Serviços — 2026
                </strong>{" "}
                para sua assinatura.
              </p>
            </div>

            <div>
              <button
                className="inline-flex cursor-default items-center justify-center rounded-xl px-4 py-2 text-xs font-bold shadow-xs"
                style={{
                  backgroundColor: effectiveBrandColor,
                  color: contrastText,
                }}
                tabIndex={-1}
                type="button"
              >
                Revisar e assinar documento
              </button>
            </div>

            <div className="space-y-1 border-t border-(--border)/70 pt-2.5 text-[0.68rem] text-(--tertiary)">
              <p>
                Dúvidas? Responda para{" "}
                <span className="font-semibold text-(--secondary)">
                  {effectiveSupport}
                </span>
                .
              </p>
              <p className="flex flex-wrap gap-2">
                <span
                  className="underline decoration-dotted underline-offset-2"
                  title={effectiveTermsUrl || "Termos padrão do SignuDoc"}
                >
                  Termos de Uso
                </span>
                <span>•</span>
                <span
                  className="underline decoration-dotted underline-offset-2"
                  title={effectivePrivacyUrl || "Política padrão do SignuDoc"}
                >
                  Política de Privacidade
                </span>
              </p>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
