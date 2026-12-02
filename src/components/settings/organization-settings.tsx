"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";

import { FieldShell, ShellButton } from "@/components/shared/form-shell";
import { ApiKeysPanel } from "@/components/settings/api-keys-panel";
import { BrandingPanel } from "@/components/settings/branding-panel";
import { EmbeddingPanel } from "@/components/settings/embedding-panel";
import { Part11Panel } from "@/components/settings/part11-panel";
import { PeoplePanel } from "@/components/settings/people-panel";
import { SecurityPanel } from "@/components/settings/security-panel";
import { SignerDataPanel } from "@/components/settings/signer-data-panel";
import { StickySaveBar } from "@/components/settings/StickySaveBar";
import { TeamsPanel } from "@/components/settings/teams-panel";
import { WebhooksPanel } from "@/components/settings/webhooks-panel";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  CUSTOM_DISCLOSURE_LEGAL_NOTE,
  CUSTOM_DISCLOSURE_NOTICE,
  tidyDisclosureText,
} from "@/lib/consent-disclosure-notice";
import type { EmailDnsRecord, EmailStatus } from "@/lib/email-status";
import type {
  OrganizationSettingsField,
  OrganizationSettingsView,
} from "@/lib/organization-settings";
import type { SignupMode } from "@/lib/signup-policy";

// The administrator's part of Settings: what the install is called, who can
// sign up, where email comes from, and whether email works yet.

const GENERIC_ERROR_MESSAGE = "Algo deu errado. Tente novamente.";
const RESEND_DOMAINS_URL = "https://resend.com/domains";
const RESEND_MARKETPLACE_URL = "https://vercel.com/marketplace/resend";

export type OrganizationSettingsSection =
  | "all"
  | "assinatura"
  | "conta"
  | "geral"
  | "integracoes"
  | "notificacoes"
  | "seguranca";

export type DirtyOrganizationSection =
  | "assinatura"
  | "geral"
  | "notificacoes"
  | "seguranca";

type OrganizationSettingsProps = {
  activeSection?: OrganizationSettingsSection;
  initialSettings: OrganizationSettingsView;
  onDirtySectionsChange?: (sections: DirtyOrganizationSection[]) => void;
};

const SECTION_COPY: Record<
  Exclude<OrganizationSettingsSection, "conta">,
  { description: string; eyebrow: string; title: string }
> = {
  all: {
    description:
      "Estas configurações se aplicam a todos que usam este site. Apenas você, o administrador, pode vê-las e alterá-las.",
    eyebrow: "Administrador",
    title: "Organização",
  },
  assinatura: {
    description:
      "Configure o termo de consentimento exibido antes da assinatura, retenção de documentos concluídos, conformidade 21 CFR Part 11 e dados de signatários.",
    eyebrow: "Assinatura & Documentos",
    title: "Regras de assinatura e retenção",
  },
  geral: {
    description:
      "Defina o nome da organização, identidade visual, logotipo e links legais exibidos no site e nos e-mails.",
    eyebrow: "Administrador",
    title: "Organização e identidade",
  },
  integracoes: {
    description:
      "Gerencie chaves de API da organização, webhooks globais e origens autorizadas para assinatura incorporada.",
    eyebrow: "Integrações da organização",
    title: "API global, webhooks e incorporação",
  },
  notificacoes: {
    description:
      "Configure os endereços de envio e suporte, verificação DNS do domínio e envio de e-mail de teste.",
    eyebrow: "Notificações",
    title: "E-mail e remetente",
  },
  seguranca: {
    description:
      "Controle quem pode criar contas, gerencie pessoas e equipes e defina políticas de autenticação e sessão.",
    eyebrow: "Segurança & Acesso",
    title: "Acesso, equipes e segurança",
  },
};

type FormErrors = Partial<Record<OrganizationSettingsField, string>>;

type Feedback = {
  message: string;
  tone: "error" | "success";
} | null;

type SettingsResponse = {
  error?: string;
  fieldErrors?: FormErrors;
  settings?: OrganizationSettingsView;
} | null;

type EmailResponse = {
  error?: string;
  status?: EmailStatus;
  test?: { sent: true; to: string } | { sent: false; message: string };
} | null;

type EmailAction = "add_domain" | "recheck" | "send_test";

const signupModeOptions: Array<{
  description: string;
  label: string;
  value: SignupMode;
}> = [
  {
    description:
      "Apenas pessoas com endereço de e-mail em um dos seus domínios podem criar uma conta.",
    label: "Pessoas da minha organização",
    value: "domains",
  },
  {
    description: "Ninguém novo pode criar uma conta.",
    label: "Ninguém",
    value: "closed",
  },
  {
    description: "Qualquer pessoa que encontrar este site pode criar uma conta.",
    label: "Qualquer pessoa",
    value: "open",
  },
];

export function OrganizationSettings({
  activeSection = "all",
  initialSettings,
  onDirtySectionsChange,
}: OrganizationSettingsProps) {
  const router = useRouter();
  const [values, setValues] = useState(initialSettings);
  const [savedValues, setSavedValues] = useState(initialSettings);
  const [errors, setErrors] = useState<FormErrors>({});
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [isSaving, setIsSaving] = useState(false);
  // Bumped after a save, so the email panel looks again: a new sender
  // address means a different domain to check.
  const [emailRevision, setEmailRevision] = useState(0);
  // The disclosure as last saved, to tell whether a save changes it.
  const [savedConsentDisclosure, setSavedConsentDisclosure] = useState(
    initialSettings.consentDisclosure,
  );
  const [isDisclosureNoticeOpen, setIsDisclosureNoticeOpen] = useState(false);

  useEffect(() => {
    if (!onDirtySectionsChange) {
      return;
    }

    const dirty: DirtyOrganizationSection[] = [];
    if (
      values.organizationName !== savedValues.organizationName ||
      values.brandColor !== savedValues.brandColor ||
      values.termsUrl !== savedValues.termsUrl ||
      values.privacyUrl !== savedValues.privacyUrl
    ) {
      dirty.push("geral");
    }
    if (
      values.consentDisclosure !== savedValues.consentDisclosure ||
      values.retentionDays !== savedValues.retentionDays
    ) {
      dirty.push("assinatura");
    }
    if (
      values.senderAddress !== savedValues.senderAddress ||
      values.supportAddress !== savedValues.supportAddress
    ) {
      dirty.push("notificacoes");
    }
    if (
      values.signupMode !== savedValues.signupMode ||
      values.allowedEmailDomains !== savedValues.allowedEmailDomains
    ) {
      dirty.push("seguranca");
    }
    onDirtySectionsChange(dirty);
  }, [onDirtySectionsChange, savedValues, values]);

  function handleChange(field: OrganizationSettingsField) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value;

      setValues((currentValues) => ({ ...currentValues, [field]: nextValue }));
      setErrors((currentErrors) => ({ ...currentErrors, [field]: undefined }));
      setFeedback(null);
    };
  }

  function setConsentDisclosure(consentDisclosure: string) {
    setValues((currentValues) => ({ ...currentValues, consentDisclosure }));
    setErrors((currentErrors) => ({
      ...currentErrors,
      consentDisclosure: undefined,
    }));
    setFeedback(null);
  }

  function handleBrandColorChange(brandColor: string) {
    setValues((currentValues) => ({ ...currentValues, brandColor }));
    setErrors((currentErrors) => ({ ...currentErrors, brandColor: undefined }));
    setFeedback(null);
  }

  function handleSignupModeChange(signupMode: SignupMode) {
    setValues((currentValues) => ({ ...currentValues, signupMode }));
    setErrors((currentErrors) => ({
      ...currentErrors,
      allowedEmailDomains: undefined,
      signupMode: undefined,
    }));
    setFeedback(null);
  }

  /**
   * Whether saving puts the administrator's own words in place of what
   * signers read now, which needs them to agree to the notice first. Going
   * back to the standard text, or saving the same words again, does not.
   */
  function savingChangesToOwnDisclosure(): boolean {
    const next = tidyDisclosureText(values.consentDisclosure);

    return (
      !values.hosted &&
      next.length > 0 &&
      next !== tidyDisclosureText(values.defaultConsentDisclosure) &&
      next !== tidyDisclosureText(savedConsentDisclosure)
    );
  }

  const isOrgFormDirty =
    values.organizationName !== savedValues.organizationName ||
    values.brandColor !== savedValues.brandColor ||
    values.termsUrl !== savedValues.termsUrl ||
    values.privacyUrl !== savedValues.privacyUrl ||
    values.consentDisclosure !== savedValues.consentDisclosure ||
    values.retentionDays !== savedValues.retentionDays ||
    values.senderAddress !== savedValues.senderAddress ||
    values.supportAddress !== savedValues.supportAddress ||
    values.signupMode !== savedValues.signupMode ||
    values.allowedEmailDomains !== savedValues.allowedEmailDomains;

  function handleDiscard() {
    if (isSaving) {
      return;
    }
    setValues(savedValues);
    setErrors({});
    setFeedback(null);
  }

  function triggerSave() {
    if (isSaving || !isOrgFormDirty) {
      return;
    }

    if (savingChangesToOwnDisclosure()) {
      setIsDisclosureNoticeOpen(true);
      return;
    }

    void saveSettings(false);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    triggerSave();
  }

  async function saveSettings(disclosureNoticeAgreed: boolean) {
    setIsDisclosureNoticeOpen(false);
    setErrors({});
    setFeedback(null);
    setIsSaving(true);

    try {
      const response = await fetch("/api/admin/settings", {
        body: JSON.stringify({
          allowedEmailDomains: values.allowedEmailDomains,
          brandColor: values.brandColor,
          consentDisclosure: values.consentDisclosure,
          consentDisclosureAcknowledged: disclosureNoticeAgreed,
          organizationName: values.organizationName,
          privacyUrl: values.privacyUrl,
          retentionDays: values.retentionDays,
          senderAddress: values.senderAddress,
          signupMode: values.signupMode,
          supportAddress: values.supportAddress,
          termsUrl: values.termsUrl,
        }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      });
      const payload = (await response
        .json()
        .catch(() => null)) as SettingsResponse;

      if (!response.ok || !payload?.settings) {
        setErrors(payload?.fieldErrors ?? {});
        setFeedback({
          message: payload?.error ?? GENERIC_ERROR_MESSAGE,
          tone: "error",
        });
        return;
      }

      setValues(payload.settings);
      setSavedValues(payload.settings);
      setSavedConsentDisclosure(payload.settings.consentDisclosure);
      setEmailRevision((revision) => revision + 1);
      setFeedback({
        message: "Configurações da organização salvas.",
        tone: "success",
      });
      // The header and the accent color come from the layout around this
      // page, which only looks them up again when asked to.
      router.refresh();
    } catch {
      setFeedback({ message: GENERIC_ERROR_MESSAGE, tone: "error" });
    } finally {
      setIsSaving(false);
    }
  }

  if (activeSection === "conta") {
    return null;
  }

  if (activeSection === "integracoes" && values.hosted) {
    return null;
  }

  const showGeral = activeSection === "all" || activeSection === "geral";
  const showAssinatura =
    activeSection === "all" || activeSection === "assinatura";
  const showNotificacoes =
    activeSection === "all" || activeSection === "notificacoes";
  const showIntegracoes =
    activeSection === "all" || activeSection === "integracoes";
  const showSeguranca =
    activeSection === "all" || activeSection === "seguranca";
  const showSettingsForm =
    showGeral || showAssinatura || showNotificacoes || showSeguranca;
  const headerCopy = SECTION_COPY[activeSection];

  return (
    <section
      className="panel scroll-mt-6 p-6 sm:p-8"
      data-animate="enter"
      data-animate-delay="2"
      id="organization"
    >
      <div className="space-y-8">
        <div className="space-y-2">
          <p className="section-eyebrow">{headerCopy.eyebrow}</p>
          <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
            {headerCopy.title}
          </h2>
          <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
            {headerCopy.description}
          </p>
        </div>

        {feedback && showSettingsForm ? (
          <p
            className={`notice ${
              feedback.tone === "success" ? "notice-success" : "notice-danger"
            }`}
            role={feedback.tone === "error" ? "alert" : "status"}
          >
            {feedback.message}
          </p>
        ) : null}

        {showSettingsForm ? (
          <form className="space-y-8" noValidate onSubmit={handleSubmit}>
            {showGeral ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FieldShell
                    disabled={isSaving}
                    error={errors.organizationName}
                    helper="Exibido no cabeçalho e em todos os e-mails enviados por este site."
                    label="Nome da organização"
                    name="organization-name"
                    onChange={handleChange("organizationName")}
                    readOnly={false}
                    value={values.organizationName}
                  />
                </div>

                {/* The hosted service runs under its own name, mark and color. */}
                {!values.hosted ? (
                  <BrandingPanel
                    brandColor={values.brandColor}
                    brandColorError={errors.brandColor}
                    disabled={isSaving}
                    logoUrl={values.logoUrl}
                    onBrandColorChange={handleBrandColorChange}
                    onLogoChange={(logoUrl) =>
                      setValues((currentValues) => ({
                        ...currentValues,
                        logoUrl,
                      }))
                    }
                  />
                ) : null}
              </>
            ) : null}

            {showSeguranca ? (
              <fieldset
                className={
                  activeSection === "all"
                    ? "space-y-4 border-t border-(--border) pt-8"
                    : "space-y-4"
                }
              >
                <legend className="float-left mb-4 w-full text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
                  Quem pode criar uma conta
                </legend>
                <p className="clear-both max-w-2xl text-sm leading-6 text-(--secondary)">
                  {values.part11Mode
                    ? "O modo 21 CFR Part 11 está ativado, portanto isso também inclui signatários. Um envelope 21 CFR Part 11 é enviado apenas para quem tem conta aqui e cuja identidade foi confirmada por um administrador em Pessoas; escolha uma regra que permita o cadastro das pessoas para quem você envia."
                    : "Isso se refere às pessoas que enviam documentos. Quem recebe um documento para assinar não precisa de conta."}
                </p>
                <div className="space-y-3">
                  {signupModeOptions.map((option) => (
                    <label
                      className="flex cursor-pointer items-start gap-3 rounded-2xl bg-(--surface) px-4 py-3.5 ring-2 ring-transparent transition has-[:checked]:bg-(--accent-softer) has-[:checked]:ring-(--accent)"
                      key={option.value}
                    >
                      <input
                        checked={values.signupMode === option.value}
                        className="mt-1 size-4 accent-(--accent)"
                        disabled={isSaving}
                        name="signup-mode"
                        onChange={() => handleSignupModeChange(option.value)}
                        type="radio"
                        value={option.value}
                      />
                      <span className="space-y-1">
                        <span className="block text-sm font-bold text-(--fg)">
                          {option.label}
                        </span>
                        <span className="block text-sm leading-6 text-(--secondary)">
                          {option.description}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
                {values.signupMode === "domains" ||
                errors.allowedEmailDomains ? (
                  <div className="max-w-xl">
                    <FieldShell
                      disabled={isSaving}
                      error={errors.allowedEmailDomains}
                      helper="Separe vários domínios com vírgulas."
                      label="Domínios de e-mail"
                      name="allowed-email-domains"
                      onChange={handleChange("allowedEmailDomains")}
                      placeholder="suaempresa.com"
                      readOnly={false}
                      value={values.allowedEmailDomains}
                    />
                  </div>
                ) : null}
              </fieldset>
            ) : null}

            {showNotificacoes ? (
              <div
                className={
                  activeSection === "all"
                    ? "space-y-5 border-t border-(--border) pt-8"
                    : "space-y-5"
                }
              >
                <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
                  Endereços de e-mail
                </h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FieldShell
                    disabled={isSaving || values.senderAddressFromEnv}
                    error={errors.senderAddress}
                    helper={
                      values.senderAddressFromEnv
                        ? "Definido pela variável de ambiente RESEND_FROM_EMAIL."
                        : "O endereço de origem dos e-mails, em um domínio próprio. Um subdomínio como notifications@sign.suaempresa.com mantém os e-mails deste site separados do seu e-mail do dia a dia."
                    }
                    label="Enviar e-mails de"
                    name="sender-address"
                    onChange={handleChange("senderAddress")}
                    placeholder="sign@suaempresa.com"
                    readOnly={values.senderAddressFromEnv}
                    type="email"
                    value={values.senderAddress}
                  />
                  <FieldShell
                    disabled={isSaving || values.supportAddressFromEnv}
                    error={errors.supportAddress}
                    helper={
                      values.supportAddressFromEnv
                        ? "Definido pela variável de ambiente SUPPORT_EMAIL."
                        : "Para onde vão as respostas e dúvidas dos signatários."
                    }
                    label="Endereço de suporte"
                    name="support-address"
                    onChange={handleChange("supportAddress")}
                    placeholder="ajuda@suaempresa.com"
                    readOnly={values.supportAddressFromEnv}
                    type="email"
                    value={values.supportAddress}
                  />
                </div>
              </div>
            ) : null}

            {showGeral && !values.hosted ? (
              <div className="space-y-5 border-t border-(--border) pt-8">
                <div className="space-y-2">
                  <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
                    Seus termos e política de privacidade
                  </h3>
                  <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
                    Opcional. Links para páginas no seu próprio site, exibidos
                    no rodapé deste site e de seus e-mails.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FieldShell
                    disabled={isSaving}
                    error={errors.termsUrl}
                    label="Link dos termos"
                    name="terms-url"
                    onChange={handleChange("termsUrl")}
                    placeholder="https://suaempresa.com/termos"
                    readOnly={false}
                    value={values.termsUrl}
                  />
                  <FieldShell
                    disabled={isSaving}
                    error={errors.privacyUrl}
                    label="Link da política de privacidade"
                    name="privacy-url"
                    onChange={handleChange("privacyUrl")}
                    placeholder="https://suaempresa.com/privacidade"
                    readOnly={false}
                    value={values.privacyUrl}
                  />
                </div>
                <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
                  Sem um link de política de privacidade, os signatários veem{" "}
                  <a
                    className="font-semibold text-(--accent-ink) underline decoration-[rgb(var(--accent-rgb)/0.35)] underline-offset-4"
                    href="/signer-privacy"
                    target="_blank"
                  >
                    um aviso gerado a partir destas configurações
                  </a>
                  . Verifique se ele está adequado à sua organização.
                </p>
              </div>
            ) : null}

            {showAssinatura && !values.hosted ? (
              <div
                className={
                  activeSection === "all"
                    ? "space-y-5 border-t border-(--border) pt-8"
                    : "space-y-5"
                }
              >
                <div className="space-y-2">
                  <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
                    O que os signatários aceitam antes de assinar
                  </h3>
                  <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
                    Opcional. Os signatários leem este texto e marcam uma caixa
                    concordando em usar registros e assinaturas eletrônicas
                    antes de assinar. Deixe em branco para usar o texto padrão
                    ou clique em &ldquo;Começar a partir do texto padrão&rdquo;
                    para editá-lo. O texto visto por cada signatário fica salvo
                    com o registro dele.
                  </p>
                </div>
                <Field className="gap-2 text-sm">
                  <FieldLabel
                    className="text-[0.8125rem] font-semibold text-(--secondary)"
                    htmlFor="consent-disclosure"
                  >
                    Texto de consentimento
                  </FieldLabel>
                  <Textarea
                    aria-describedby="consent-disclosure-description"
                    aria-invalid={errors.consentDisclosure ? true : undefined}
                    className={
                      errors.consentDisclosure
                        ? "min-h-48 border-(--danger)"
                        : "min-h-48"
                    }
                    disabled={isSaving}
                    id="consent-disclosure"
                    maxLength={6000}
                    name="consent-disclosure"
                    onChange={(event) =>
                      setConsentDisclosure(event.target.value)
                    }
                    placeholder="Texto padrão"
                    value={values.consentDisclosure}
                  />
                  {errors.consentDisclosure ? (
                    <FieldError
                      className="text-xs font-semibold text-(--danger)"
                      id="consent-disclosure-description"
                    >
                      {errors.consentDisclosure}
                    </FieldError>
                  ) : (
                    <FieldDescription
                      className="text-xs leading-5 text-(--tertiary)"
                      id="consent-disclosure-description"
                    >
                      Separe parágrafos com uma linha em branco. Inicie uma
                      linha com ## e um espaço para criar um título. Escreva{" "}
                      {"{sender}"} onde deve aparecer o nome do remetente e{" "}
                      {"{contact}"} onde deve aparecer o endereço de contato.
                    </FieldDescription>
                  )}
                  <p className="text-xs leading-5 text-(--secondary)">
                    {CUSTOM_DISCLOSURE_LEGAL_NOTE}
                  </p>
                </Field>
                <div className="flex flex-wrap gap-3">
                  <ShellButton
                    disabled={isSaving}
                    onClick={() =>
                      setConsentDisclosure(values.defaultConsentDisclosure)
                    }
                    variant="secondary"
                  >
                    Começar a partir do texto padrão
                  </ShellButton>
                  {values.consentDisclosure.length > 0 ? (
                    <ShellButton
                      disabled={isSaving}
                      onClick={() => setConsentDisclosure("")}
                      variant="ghost"
                    >
                      Usar o texto padrão
                    </ShellButton>
                  ) : null}
                </div>
              </div>
            ) : null}

            {showAssinatura ? (
              <div className="space-y-5 border-t border-(--border) pt-8">
                <div className="space-y-2">
                  <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
                    Por quanto tempo manter documentos concluídos
                  </h3>
                  <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
                    Opcional. Após esse número de dias, um envelope concluído,
                    recusado ou cancelado é excluído junto com sua trilha de
                    auditoria. O remetente recebe um e-mail 30 dias antes. Deixe
                    em branco para mantê-los até que alguém os exclua. Muitos
                    registros precisam ser mantidos por anos, portanto verifique
                    o que se aplica ao seu caso antes de definir este prazo.
                  </p>
                </div>
                <div className="max-w-xs">
                  <FieldShell
                    disabled={isSaving || values.part11Mode}
                    error={errors.retentionDays}
                    helper={
                      values.part11Mode
                        ? "Desativado enquanto o modo 21 CFR Part 11 estiver ligado: esses registros só são excluídos manualmente."
                        : undefined
                    }
                    label="Dias para manter"
                    name="retention-days"
                    onChange={handleChange("retentionDays")}
                    placeholder="Manter até excluir"
                    readOnly={false}
                    value={values.retentionDays}
                  />
                </div>
              </div>
            ) : null}

            <button className="sr-only" type="submit">
              Salvar configurações da organização
            </button>
          </form>
        ) : null}

        {isDisclosureNoticeOpen ? (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) {
                setIsDisclosureNoticeOpen(false);
              }
            }}
          >
            <DialogContent
              className="max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto sm:p-8"
              showCloseButton={false}
            >
              <DialogHeader className="space-y-3">
                <DialogTitle>{CUSTOM_DISCLOSURE_NOTICE.title}</DialogTitle>
                <DialogDescription asChild>
                  <div className="space-y-3 text-sm leading-6 text-(--secondary)">
                    {CUSTOM_DISCLOSURE_NOTICE.paragraphs.map((paragraph) => (
                      <p key={paragraph.text}>
                        {paragraph.lead ? (
                          <strong className="font-bold text-(--fg)">
                            {paragraph.lead}{" "}
                          </strong>
                        ) : null}
                        {paragraph.text}
                      </p>
                    ))}
                  </div>
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="gap-3 sm:justify-end">
                <ShellButton
                  onClick={() => setIsDisclosureNoticeOpen(false)}
                  variant="secondary"
                >
                  Cancelar
                </ShellButton>
                <ShellButton onClick={() => void saveSettings(true)}>
                  {CUSTOM_DISCLOSURE_NOTICE.agree}
                </ShellButton>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        ) : null}

        {showNotificacoes ? <EmailSetupPanel key={emailRevision} /> : null}

        {/* The hosted service's accounts are strangers to each other, not
            one organization, so it has no list of them here. */}
        {showSeguranca && !values.hosted ? (
          <PeoplePanel part11Mode={values.part11Mode} />
        ) : null}

        {showSeguranca && !values.hosted ? <TeamsPanel /> : null}

        {showSeguranca && !values.hosted ? (
          <SecurityPanel
            initialRequireTwoFactor={values.requireTwoFactor}
            initialSessionIdleMinutes={values.sessionIdleMinutes}
            initialSessionMaxHours={values.sessionMaxHours}
          />
        ) : null}

        {showAssinatura && !values.hosted ? (
          <Part11Panel initialEnabled={values.part11Mode} />
        ) : null}

        {showIntegracoes && !values.hosted ? <ApiKeysPanel /> : null}

        {showIntegracoes && !values.hosted ? <WebhooksPanel /> : null}

        {showIntegracoes && !values.hosted ? <EmbeddingPanel /> : null}

        {showAssinatura ? <SignerDataPanel /> : null}
      </div>

      {showSettingsForm ? (
        <StickySaveBar
          isDirty={isOrgFormDirty}
          isSaving={isSaving}
          onDiscard={handleDiscard}
          onSave={triggerSave}
        />
      ) : null}
    </section>
  );
}

async function fetchEmailStatus(
  signal: AbortSignal,
): Promise<{ error: string; status: null } | { status: EmailStatus }> {
  const response = await fetch("/api/admin/email", { signal });
  const payload = (await response.json().catch(() => null)) as EmailResponse;

  if (!response.ok || !payload?.status) {
    return { error: payload?.error ?? GENERIC_ERROR_MESSAGE, status: null };
  }

  return { status: payload.status };
}

function EmailSetupPanel() {
  const [status, setStatus] = useState<EmailStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<EmailAction | null>(null);
  const [testResult, setTestResult] = useState<Feedback>(null);

  useEffect(() => {
    const controller = new AbortController();

    fetchEmailStatus(controller.signal)
      .then((result) => {
        if (result.status) {
          setLoadError(null);
          setStatus(result.status);
        } else {
          setLoadError(result.error);
        }
      })
      .catch((error: unknown) => {
        // Leaving the page cancels the request; that is not a failure.
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setLoadError(GENERIC_ERROR_MESSAGE);
        }
      });

    return () => controller.abort();
  }, []);

  async function runAction(action: EmailAction) {
    if (pendingAction) {
      return;
    }

    setPendingAction(action);
    setTestResult(null);

    try {
      const response = await fetch("/api/admin/email", {
        body: JSON.stringify({ action }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const payload = (await response
        .json()
        .catch(() => null)) as EmailResponse;

      if (payload?.status) {
        setLoadError(null);
        setStatus(payload.status);
      }

      if (payload?.test) {
        setTestResult(
          payload.test.sent
            ? {
                message: `E-mail de teste enviado para ${payload.test.to}. Verifique essa caixa de entrada.`,
                tone: "success",
              }
            : { message: payload.test.message, tone: "error" },
        );
      } else if (!response.ok) {
        setLoadError(payload?.error ?? GENERIC_ERROR_MESSAGE);
      }
    } catch {
      setLoadError(GENERIC_ERROR_MESSAGE);
    } finally {
      setPendingAction(null);
    }
  }

  const summary = status ? describeEmailStatus(status) : null;
  const canSendTest =
    status !== null &&
    status.state !== "missing_key" &&
    status.state !== "capture" &&
    status.state !== "capture_refused";

  return (
    <div className="space-y-5 border-t border-(--border) pt-8" id="email-setup">
      <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
        Configuração de e-mail
      </h3>

      {loadError ? (
        <p className="notice notice-danger" role="alert">
          {loadError}
        </p>
      ) : null}

      {!summary ? (
        loadError ? null : (
          <p className="text-sm text-(--secondary)">Verificando e-mail…</p>
        )
      ) : (
        <div
          className={`space-y-2 rounded-2xl px-5 py-4 ${
            summary.ready ? "bg-(--success-soft)" : "bg-(--surface)"
          }`}
          data-email-state={status?.state}
        >
          <p className="text-sm font-bold text-(--fg)">{summary.title}</p>
          {summary.lines.map((line) => (
            <p className="text-sm leading-6 text-(--secondary)" key={line}>
              {line}
            </p>
          ))}
          {summary.steps ? (
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-6 text-(--secondary) marker:font-semibold marker:text-(--fg)">
              {summary.steps.map((step) => (
                <li key={step.text}>
                  {step.text}
                  {step.link ? (
                    <>
                      {" "}
                      <a
                        className="font-semibold text-(--accent-ink) underline underline-offset-4"
                        href={step.link.href}
                        rel="noreferrer"
                        target="_blank"
                      >
                        {step.link.label}
                      </a>
                    </>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      )}

      {status?.state === "domain_pending" ? (
        <DnsRecordsTable domain={status.domain} records={status.records} />
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {status?.state === "domain_missing" ? (
          <ShellButton
            disabled={pendingAction !== null}
            loading={pendingAction === "add_domain"}
            onClick={() => void runAction("add_domain")}
          >
            {pendingAction === "add_domain"
              ? "Adicionando..."
              : `Configurar ${status.domain}`}
          </ShellButton>
        ) : null}
        {status?.state === "domain_pending" ? (
          <ShellButton
            disabled={pendingAction !== null}
            loading={pendingAction === "recheck"}
            onClick={() => void runAction("recheck")}
          >
            {pendingAction === "recheck"
              ? "Verificando..."
              : "Verificar registros DNS"}
          </ShellButton>
        ) : null}
        {canSendTest ? (
          <ShellButton
            disabled={pendingAction !== null}
            loading={pendingAction === "send_test"}
            onClick={() => void runAction("send_test")}
            variant="secondary"
          >
            {pendingAction === "send_test"
              ? "Enviando..."
              : "Enviar um e-mail de teste para mim"}
          </ShellButton>
        ) : null}
        {status?.state === "restricted_key" ||
        status?.state === "error" ||
        status?.state === "test_sender" ? (
          <ShellButton href={RESEND_DOMAINS_URL} variant="ghost">
            Abrir Resend
          </ShellButton>
        ) : null}
      </div>

      {testResult ? (
        <p
          className={`notice ${
            testResult.tone === "success" ? "notice-success" : "notice-danger"
          }`}
          role={testResult.tone === "error" ? "alert" : "status"}
        >
          {testResult.message}
        </p>
      ) : null}
    </div>
  );
}

type EmailStep = {
  link?: { href: string; label: string };
  text: string;
};

function describeEmailStatus(status: EmailStatus): {
  lines: string[];
  ready: boolean;
  steps?: EmailStep[];
  title: string;
} {
  switch (status.state) {
    case "capture":
      return {
        lines: [
          "Esta é uma configuração de desenvolvimento. Os e-mails são salvos em uma pasta nesta máquina em vez de serem enviados.",
        ],
        ready: true,
        title: "Os e-mails estão sendo capturados, não enviados",
      };
    case "capture_refused":
      return status.onVercel
        ? {
            lines: [
              "EMAIL_DRIVER=capture descarta todos os e-mails e não pode ser usado em produção, portanto este site se recusa a enviar qualquer mensagem: sem confirmações de cadastro e sem convites de assinatura.",
            ],
            ready: false,
            steps: [
              {
                text: "Neste projeto na Vercel, abra Settings, depois Environment Variables, e remova EMAIL_DRIVER (ou defina-o como resend).",
              },
              {
                link: {
                  href: RESEND_MARKETPLACE_URL,
                  label: "Resend no Vercel Marketplace",
                },
                text: "Conecte o Resend e verifique se RESEND_API_KEY está listado para Production.",
              },
              {
                text: "Abra Deployments, clique no menu ••• do deploy de Production mais recente e escolha Redeploy; depois, recarregue esta página.",
              },
            ],
            title: "Não é possível enviar e-mails com EMAIL_DRIVER=capture",
          }
        : {
            lines: [
              "EMAIL_DRIVER=capture descarta todos os e-mails e não pode ser usado em produção, portanto este site se recusa a enviar qualquer mensagem: sem confirmações de cadastro e sem convites de assinatura.",
            ],
            ready: false,
            steps: [
              {
                text: "Remova EMAIL_DRIVER=capture das variáveis de ambiente onde este site é executado (ou defina EMAIL_DRIVER=resend).",
              },
              {
                link: {
                  href: "https://resend.com/api-keys",
                  label: "Chaves de API do Resend",
                },
                text: "Configure um provedor de envio definindo RESEND_API_KEY caso ainda não esteja definido.",
              },
              { text: "Reinicie o aplicativo e recarregue esta página." },
            ],
            title: "Não é possível enviar e-mails com EMAIL_DRIVER=capture",
          };
    case "missing_key":
      return status.onVercel
        ? {
            lines: [
              "Este site não possui uma chave de API do Resend, portanto não pode enviar nada: sem confirmações de cadastro e sem convites de assinatura.",
            ],
            ready: false,
            steps: [
              {
                link: {
                  href: RESEND_MARKETPLACE_URL,
                  label: "Resend no Vercel Marketplace",
                },
                text: "Abra o Resend no Vercel Marketplace. Escolha Install (ou Connect Project se sua equipe já tiver Resend) e conecte-o a este projeto.",
              },
              {
                text: "Neste projeto na Vercel, abra Settings, depois Environment Variables, e verifique se RESEND_API_KEY está listado para Production.",
              },
              {
                text: "Abra Deployments, clique no menu ••• do deploy de Production mais recente e escolha Redeploy. Variáveis de ambiente só alcançam deploys feitos após serem adicionadas, então um site publicado antes da conexão do Resend continua sem chave até ser republicado.",
              },
              {
                text: "Quando o novo deploy estiver pronto, recarregue esta página.",
              },
            ],
            title: "O e-mail não está conectado",
          }
        : {
            lines: [
              "Este site não possui uma chave de API do Resend, portanto não pode enviar nada: sem confirmações de cadastro e sem convites de assinatura.",
            ],
            ready: false,
            steps: [
              {
                link: {
                  href: "https://resend.com/api-keys",
                  label: "Chaves de API do Resend",
                },
                text: "Crie uma chave de API no Resend com acesso total, para que esta página possa adicionar seu domínio e verificar seus registros DNS.",
              },
              {
                text: "Defina-a na variável de ambiente RESEND_API_KEY onde este site é executado.",
              },
              { text: "Reinicie o aplicativo e recarregue esta página." },
            ],
            title: "O e-mail não está conectado",
          };
    case "test_sender":
      return {
        lines: [
          `Os e-mails estão sendo enviados pelo endereço de teste compartilhado do Resend (${status.senderAddress}). O Resend entrega esses e-mails apenas para o proprietário da conta Resend, portanto signatários e novos usuários ainda não receberão nada.`,
          'Informe um endereço no seu próprio domínio em "Enviar e-mails de" acima e salve. Os registros DNS a adicionar aparecerão aqui.',
        ],
        ready: false,
        title: "Por enquanto, os e-mails chegam apenas a você",
      };
    case "domain_missing":
      return {
        lines: [
          `${status.domain} ainda não foi adicionado à sua conta Resend. Configure-o aqui para obter os registros DNS que comprovam sua propriedade.`,
        ],
        ready: false,
        title: `${status.domain} precisa ser configurado`,
      };
    case "domain_pending":
      return {
        lines: [
          `Adicione estes registros onde o DNS de ${status.domain} é gerenciado e depois verifique-os. Alterações de DNS podem levar alguns minutos para propagar e, às vezes, mais tempo.`,
          ...(status.mayAlreadySend
            ? [
                "O Resend já verificou parte deste domínio, então o envio pode já estar funcionando. Envie um e-mail de teste para si mesmo para confirmar. Se chegar, o e-mail está funcionando.",
              ]
            : []),
        ],
        ready: false,
        title: `Aguardando os registros DNS de ${status.domain}`,
      };
    case "restricted_key":
      return {
        lines: [
          `A chave do Resend deste site tem permissão apenas para enviar e-mails, portanto não consegue verificar ${status.domain} por aqui. Abra o Resend para adicionar o domínio e ver seus registros DNS.`,
          "Quando terminar, envie um e-mail de teste para si mesmo. Se chegar, o e-mail está funcionando.",
        ],
        ready: false,
        title: "Conclua o domínio no Resend",
      };
    case "ready":
      return {
        lines: [
          `Os e-mails são enviados de ${status.senderAddress}, e ${status.domain} está verificado.`,
        ],
        ready: true,
        title: "O e-mail está funcionando",
      };
    case "error":
      return {
        lines: [
          `Não foi possível consultar o Resend sobre o e-mail deste site: ${status.message}`,
        ],
        ready: false,
        title: "Não foi possível verificar o e-mail",
      };
  }
}

function DnsRecordsTable({
  domain,
  records,
}: {
  domain: string;
  records: readonly EmailDnsRecord[];
}) {
  if (records.length === 0) {
    return (
      <p className="text-sm leading-6 text-(--secondary)">
        O Resend não listou nenhum registro para {domain}. Abra o Resend para
        vê-los.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-(--border)">
      <table className="w-full min-w-[640px] border-collapse text-left text-sm">
        <caption className="sr-only">
          Registros DNS a adicionar para {domain}
        </caption>
        <thead>
          <tr className="border-b border-(--border) bg-(--surface) text-xs text-(--tertiary)">
            <th className="px-4 py-3 font-semibold" scope="col">
              Tipo
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Nome
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Valor
            </th>
            <th className="px-4 py-3 font-semibold" scope="col">
              Status
            </th>
          </tr>
        </thead>
        <tbody>
          {records.map((record) => (
            <tr
              className="border-b border-(--border) align-top last:border-b-0"
              key={`${record.type}-${record.name}-${record.value}`}
            >
              <td className="px-4 py-3 font-semibold text-(--fg)">
                {record.type}
                {record.priority !== null ? (
                  <span className="block text-xs font-normal text-(--tertiary)">
                    Prioridade {record.priority}
                  </span>
                ) : null}
              </td>
              <td className="px-4 py-3 font-mono text-[0.8rem] break-all text-(--fg)">
                {record.name}
              </td>
              <td className="px-4 py-3 font-mono text-[0.8rem] break-all text-(--fg)">
                {record.value}
              </td>
              <td className="px-4 py-3 text-(--secondary)">
                {record.status === "verified"
                  ? "Encontrado"
                  : "Ainda não encontrado"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
