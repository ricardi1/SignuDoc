"use client";

import {
  ExternalLinkIcon,
  Loader2Icon,
  PencilIcon,
  ShieldCheckIcon,
  XIcon,
} from "lucide-react";
import { useEffect, type ReactNode } from "react";

import { FieldShell } from "@/components/shared/form-shell";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DEFAULT_BRAND_COLOR,
  getContrastingTextColor,
  normalizeBrandColor,
} from "@/lib/brand-color";
import type { SigningPayload } from "@/lib/schemas/signing";
import { getSignatureFontById } from "@/lib/signature-fonts";
import type { SignaturePadValue } from "./SignaturePadSelector";
import type { SigningWorkspaceBranding } from "./SigningTrustHeader";

type SigningConfirmSheetProps = {
  branding: SigningWorkspaceBranding;
  confirmDisabled: boolean;
  confirmLabel: string;
  errorMessage: string | null;
  hasInitialsFields?: boolean;
  initialsPreviewUrl?: string | null;
  isApprover: boolean;
  isConsentChecked: boolean;
  isLocationConsentChecked?: boolean;
  isMeaningConfirmed: boolean;
  isSubmitting: boolean;
  onChangeSignature?: () => void;
  onClose: () => void;
  onConfirm: () => void;
  onConsentCheckedChange: (checked: boolean) => void;
  onLocationConsentCheckedChange?: (checked: boolean) => void;
  onMeaningConfirmedChange: (checked: boolean) => void;
  onReauthEmailChange: (value: string) => void;
  onReauthPasswordChange: (value: string) => void;
  open: boolean;
  part11: SigningPayload["part11"];
  providerSignature: SigningPayload["providerSignature"];
  reauthEmail: string;
  reauthPassword: string;
  record: SigningPayload;
  signaturePadValue?: SignaturePadValue;
  signaturePreviewUrl?: string | null;
  signerRoleLabel: string;
  signerTaxIdFormatted: string | null;
  extraContent?: ReactNode;
};

export function SigningConfirmSheet({
  branding,
  confirmDisabled,
  confirmLabel,
  errorMessage,
  extraContent,
  hasInitialsFields = false,
  initialsPreviewUrl,
  isApprover,
  isConsentChecked,
  isLocationConsentChecked = true,
  isMeaningConfirmed,
  isSubmitting,
  onChangeSignature,
  onClose,
  onConfirm,
  onConsentCheckedChange,
  onLocationConsentCheckedChange,
  onMeaningConfirmedChange,
  onReauthEmailChange,
  onReauthPasswordChange,
  open,
  part11,
  providerSignature,
  reauthEmail,
  reauthPassword,
  record,
  signaturePadValue,
  signaturePreviewUrl,
  signerRoleLabel,
  signerTaxIdFormatted,
}: SigningConfirmSheetProps) {
  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSubmitting) {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isSubmitting, onClose, open]);

  if (!open) {
    return null;
  }

  const brandHex =
    normalizeBrandColor(branding.brandColor) ?? DEFAULT_BRAND_COLOR;
  const brandTextColor = getContrastingTextColor(brandHex);

  return (
    <div
      aria-labelledby="confirm-sheet-title"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-4"
      role="dialog"
    >
      {/* Backdrop */}
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px] transition-opacity"
        onClick={() => {
          if (!isSubmitting) {
            onClose();
          }
        }}
      />

      {/* Bottom-Sheet (mobile) / Modal centralizado (desktop) */}
      <div className="relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl md:max-w-lg md:rounded-2xl">
        {/* Drag handle mobile */}
        <div className="flex justify-center pt-2.5 md:hidden">
          <span
            aria-hidden="true"
            className="h-1.5 w-11 rounded-full bg-slate-300"
          />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-(--border) px-5 pb-4 pt-3 md:px-6 md:pt-5">
          <div>
            <h2
              className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)"
              id="confirm-sheet-title"
            >
              {isApprover ? "Confirmar aprovação" : "Confirmar assinatura"}
            </h2>
            <p className="mt-0.5 text-xs leading-5 text-(--secondary)">
              Confira seus dados e aceite os termos legais para concluir.
            </p>
          </div>
          <button
            aria-label="Fechar"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-(--tertiary) transition hover:bg-(--surface) hover:text-(--fg) disabled:opacity-40"
            disabled={isSubmitting}
            onClick={onClose}
            type="button"
          >
            <XIcon className="size-4" />
          </button>
        </div>

        {/* Conteúdo rolável */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 md:px-6">
          {/* Resumo do signatário */}
          <div className="rounded-2xl border border-(--border) bg-(--surface-subtle) p-3.5 text-xs">
            <div className="flex items-center gap-2 font-bold uppercase tracking-wider text-(--tertiary)">
              <ShieldCheckIcon className="size-3.5 text-(--accent)" />
              Resumo do signatário
            </div>
            <dl className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              <div>
                <dt className="text-(--tertiary)">Nome</dt>
                <dd className="font-bold text-(--fg)">{record.signer.name}</dd>
              </div>
              <div>
                <dt className="text-(--tertiary)">Papel</dt>
                <dd className="font-bold text-(--fg)">{signerRoleLabel}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-(--tertiary)">E-mail</dt>
                <dd className="truncate font-semibold text-(--fg)">
                  {record.signer.email}
                </dd>
              </div>
              {signerTaxIdFormatted ? (
                <div className="sm:col-span-2">
                  <dt className="text-(--tertiary)">CPF / CNPJ</dt>
                  <dd className="font-semibold text-(--fg)">
                    {signerTaxIdFormatted}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>

          {/* Prévia somente leitura da assinatura definida na Etapa 1 */}
          {!isApprover && signaturePadValue ? (
            <div className="space-y-2 rounded-2xl border border-(--border) bg-white p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-(--tertiary)">
                  Sua assinatura
                </p>
                {onChangeSignature ? (
                  <button
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-(--accent-ink) transition hover:bg-(--accent-softer) disabled:opacity-40"
                    disabled={isSubmitting}
                    onClick={onChangeSignature}
                    type="button"
                  >
                    <PencilIcon aria-hidden="true" className="size-3" />
                    Alterar assinatura
                  </button>
                ) : null}
              </div>

              <div
                className={
                  hasInitialsFields
                    ? "grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_132px]"
                    : undefined
                }
              >
                <div className="rounded-xl border border-(--border) bg-slate-50/70 px-4 py-3 text-center">
                  {signaturePreviewUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      alt="Prévia da assinatura definida"
                      className="mx-auto max-h-16 w-auto object-contain"
                      src={signaturePreviewUrl}
                    />
                  ) : signaturePadValue.mode === "drawn" &&
                    signaturePadValue.drawnDataUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      alt="Prévia da assinatura desenhada"
                      className="mx-auto max-h-16 w-auto object-contain"
                      src={signaturePadValue.drawnDataUrl}
                    />
                  ) : (
                    <div
                      className="truncate text-3xl text-[#0F172A]"
                      style={{
                        fontFamily: `var(${getSignatureFontById(signaturePadValue.signatureFont).cssVar}), "${getSignatureFontById(signaturePadValue.signatureFont).fontFamily}", cursive`,
                        fontWeight: getSignatureFontById(
                          signaturePadValue.signatureFont,
                        ).weight,
                        lineHeight: 1.35,
                      }}
                    >
                      {signaturePadValue.signatureText.trim() ||
                        record.signer.name}
                    </div>
                  )}
                  <div className="mx-auto mt-2 h-px w-4/5 bg-slate-300" />
                  <p className="mt-1.5 text-[0.7rem] font-medium text-(--tertiary)">
                    {signaturePadValue.mode === "drawn"
                      ? "Assinatura desenhada à mão"
                      : `Estilo: ${getSignatureFontById(signaturePadValue.signatureFont).label}`}
                  </p>
                </div>

                {hasInitialsFields ? (
                  <div className="flex flex-col justify-between rounded-xl border border-(--border) bg-slate-50/70 px-3 py-3 text-center">
                    {initialsPreviewUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        alt="Prévia da rubrica definida"
                        className="mx-auto max-h-16 w-auto object-contain"
                        src={initialsPreviewUrl}
                      />
                    ) : signaturePadValue.mode === "drawn" &&
                      signaturePadValue.initialsDrawnDataUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        alt="Prévia da rubrica desenhada"
                        className="mx-auto max-h-16 w-auto object-contain"
                        src={signaturePadValue.initialsDrawnDataUrl}
                      />
                    ) : (
                      <div
                        className="text-3xl text-[#0F172A]"
                        style={{
                          fontFamily: `var(${getSignatureFontById(signaturePadValue.signatureFont).cssVar}), "${getSignatureFontById(signaturePadValue.signatureFont).fontFamily}", cursive`,
                          fontWeight: getSignatureFontById(
                            signaturePadValue.signatureFont,
                          ).weight,
                          lineHeight: 1.35,
                        }}
                      >
                        {signaturePadValue.initialsText.trim()}
                      </div>
                    )}
                    <div>
                      <div className="mx-auto mt-2 h-px w-4/5 bg-slate-300" />
                      <p className="mt-1.5 text-[0.7rem] font-medium text-(--tertiary)">
                        Rubrica
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* Consentimento legal efetivo do workspace */}
          <div className="space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-(--tertiary)">
              Consentimento legal
            </p>
            <div className="max-h-36 space-y-3 overflow-y-auto rounded-xl border border-(--border) bg-slate-50/80 p-3.5 text-xs leading-5 text-(--secondary)">
              {record.disclosure.sections.map((section, index) => (
                <div key={`${index}-${section.heading}`}>
                  {section.heading ? (
                    <p className="font-bold text-(--fg)">{section.heading}</p>
                  ) : null}
                  <p className="mt-0.5 whitespace-pre-line">{section.text}</p>
                </div>
              ))}
            </div>

            {branding.termsUrl || branding.privacyUrl ? (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                {branding.termsUrl ? (
                  <a
                    className="inline-flex items-center gap-1 font-semibold text-(--accent) underline underline-offset-2"
                    href={branding.termsUrl}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    Termos de Uso
                    <ExternalLinkIcon className="size-3" />
                  </a>
                ) : null}
                {branding.privacyUrl ? (
                  <a
                    className="inline-flex items-center gap-1 font-semibold text-(--accent) underline underline-offset-2"
                    href={branding.privacyUrl}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    Política de Privacidade
                    <ExternalLinkIcon className="size-3" />
                  </a>
                ) : null}
              </div>
            ) : null}

            {onLocationConsentCheckedChange ? (
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-(--border) bg-slate-50/60 p-3 text-xs leading-5 text-(--secondary)">
                <Checkbox
                  aria-label="Autorizo registrar minha localização aproximada no certificado de assinatura (opcional)"
                  checked={isLocationConsentChecked}
                  className="mt-0.5"
                  disabled={isSubmitting}
                  onCheckedChange={(checked) =>
                    onLocationConsentCheckedChange(checked === true)
                  }
                />
                <span>
                  Autorizo registrar minha localização aproximada no certificado
                  de assinatura{" "}
                  <span className="font-semibold text-(--tertiary)">
                    (opcional)
                  </span>
                </span>
              </label>
            ) : null}

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-(--border) bg-white p-3 text-xs leading-5 text-(--fg)">
              <Checkbox
                aria-label="Concordo em assinar eletronicamente este documento"
                checked={isConsentChecked}
                className="mt-0.5"
                disabled={isSubmitting}
                onCheckedChange={(checked) =>
                  onConsentCheckedChange(checked === true)
                }
              />
              <span>{record.disclosure.statement}</span>
            </label>
          </div>

          {providerSignature && !isApprover ? (
            <div className="rounded-xl border border-(--border) bg-(--surface-subtle) p-3.5 text-xs leading-5 text-(--secondary)">
              Este documento solicita{" "}
              {providerSignature.level === "qualified"
                ? "assinatura eletrônica qualificada"
                : "assinatura eletrônica avançada"}{" "}
              via <strong>{providerSignature.providerName}</strong>. Ao
              continuar, você será direcionado para concluir a validação do seu
              certificado.
            </div>
          ) : null}

          {part11 ? (
            <div className="space-y-3 rounded-2xl border border-(--border) bg-(--surface-subtle) p-3.5">
              <div>
                <p className="text-xs font-semibold text-(--tertiary)">
                  Significado da assinatura
                </p>
                <p className="mt-0.5 text-xs font-bold text-(--fg)">
                  {part11.meaningLabel}: {part11.meaningStatement}
                </p>
              </div>
              <label className="flex items-start gap-2.5 text-xs leading-5 text-(--secondary)">
                <Checkbox
                  aria-label="Confirmo o significado da minha assinatura"
                  checked={isMeaningConfirmed}
                  className="mt-0.5"
                  disabled={isSubmitting}
                  onCheckedChange={(checked) =>
                    onMeaningConfirmedChange(checked === true)
                  }
                />
                <span>
                  Confirmo este significado. Meu nome, data/hora e este
                  significado serão impressos junto à assinatura.
                </span>
              </label>
              <FieldShell
                autoComplete="username"
                disabled={isSubmitting}
                label="Endereço de e-mail"
                name="reauth-email"
                onChange={(event) => onReauthEmailChange(event.target.value)}
                readOnly={false}
                type="email"
                value={reauthEmail}
              />
              <FieldShell
                autoComplete="current-password"
                disabled={isSubmitting}
                label="Senha"
                name="reauth-password"
                onChange={(event) => onReauthPasswordChange(event.target.value)}
                readOnly={false}
                type="password"
                value={reauthPassword}
              />
            </div>
          ) : null}

          {extraContent}

          {errorMessage ? (
            <div className="notice notice-danger text-sm" role="alert">
              {errorMessage}
            </div>
          ) : null}
        </div>

        {/* Rodapé com botão de confirmação */}
        <div className="flex flex-col-reverse gap-2.5 border-t border-(--border) bg-slate-50/80 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3.5 sm:flex-row sm:justify-end md:px-6 md:pb-4">
          <button
            className="btn-quiet min-h-11 px-4 text-sm font-semibold"
            disabled={isSubmitting}
            onClick={onClose}
            type="button"
          >
            Voltar
          </button>
          <button
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold shadow-sm transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={confirmDisabled || isSubmitting}
            onClick={onConfirm}
            style={{
              backgroundColor: brandHex,
              color: brandTextColor,
            }}
            type="button"
          >
            {isSubmitting ? (
              <>
                <Loader2Icon className="size-4 animate-spin" />
                <span>
                  {isApprover
                    ? "Confirmando aprovação..."
                    : "Finalizando assinatura..."}
                </span>
              </>
            ) : (
              <span>{confirmLabel}</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
