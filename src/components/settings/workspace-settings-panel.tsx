"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";

import { BrandingLivePreview } from "@/components/settings/BrandingLivePreview";
import { StickySaveBar } from "@/components/settings/StickySaveBar";
import { FieldShell, ShellButton } from "@/components/shared/form-shell";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { MAX_LOGO_BYTES } from "@/lib/branding";
import type { WorkspaceSettingsView } from "@/lib/workspace-settings";

export type WorkspaceSettingsSection = "canais" | "identidade";

type WorkspaceSettingsPanelProps = {
  activeSection: WorkspaceSettingsSection | "hidden";
  initialSettings: WorkspaceSettingsView;
  onDirtySectionsChange?: (sections: WorkspaceSettingsSection[]) => void;
  workspaceName: string;
};

type Feedback = {
  message: string;
  tone: "error" | "success";
} | null;

function InheritedBadge({
  disabled = false,
  fallbackValue,
  inherited,
  onRestore,
}: {
  disabled?: boolean;
  fallbackValue?: string;
  inherited: boolean;
  onRestore?: () => void;
}) {
  if (!inherited) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center rounded-full bg-(--accent-softer) px-2 py-0.5 text-[0.7rem] font-semibold text-(--accent-ink)">
          Personalizado
        </span>
        {onRestore ? (
          <button
            className="text-xs font-semibold text-(--tertiary) underline underline-offset-2 transition hover:text-(--fg) disabled:opacity-50"
            disabled={disabled}
            onClick={onRestore}
            type="button"
          >
            Restaurar padrão
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <span className="inline-flex items-center rounded-full bg-(--surface-subtle) px-2 py-0.5 text-[0.7rem] font-semibold text-(--secondary)">
      Usando padrão global{fallbackValue ? `: ${fallbackValue}` : ""}
    </span>
  );
}

export function WorkspaceSettingsPanel({
  activeSection,
  initialSettings,
  onDirtySectionsChange,
  workspaceName,
}: WorkspaceSettingsPanelProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [values, setValues] = useState(initialSettings);
  const [savedValues, setSavedValues] = useState(initialSettings);
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const [pendingLogoPreviewUrl, setPendingLogoPreviewUrl] = useState<
    string | null
  >(null);
  const [pendingRemoveLogo, setPendingRemoveLogo] = useState(false);
  const [evolutionApiKey, setEvolutionApiKey] = useState("");
  const [clearEvolutionApiKey, setClearEvolutionApiKey] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  useEffect(() => {
    setValues(initialSettings);
    setSavedValues(initialSettings);
    setPendingLogoFile(null);
    setPendingRemoveLogo(false);
    setEvolutionApiKey("");
    setClearEvolutionApiKey(false);
    setFeedback(null);
  }, [initialSettings]);

  // Manage object URL lifecycle for staged logo uploads.
  useEffect(() => {
    if (!pendingLogoFile) {
      setPendingLogoPreviewUrl(null);
      return;
    }

    const objectUrl = URL.createObjectURL(pendingLogoFile);
    setPendingLogoPreviewUrl(objectUrl);

    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [pendingLogoFile]);

  const isIdentidadeDirty =
    values.organizationName !== savedValues.organizationName ||
    values.brandColor !== savedValues.brandColor ||
    values.termsUrl !== savedValues.termsUrl ||
    values.privacyUrl !== savedValues.privacyUrl ||
    values.consentDisclosure !== savedValues.consentDisclosure ||
    pendingLogoFile !== null ||
    pendingRemoveLogo;

  const isCanaisDirty =
    values.senderAddress !== savedValues.senderAddress ||
    values.supportAddress !== savedValues.supportAddress ||
    values.evolutionInstanceName !== savedValues.evolutionInstanceName ||
    values.evolutionApiUrl !== savedValues.evolutionApiUrl ||
    evolutionApiKey.trim().length > 0 ||
    clearEvolutionApiKey;

  const isAnyDirty = isIdentidadeDirty || isCanaisDirty;

  useEffect(() => {
    if (!onDirtySectionsChange) {
      return;
    }

    const dirty: WorkspaceSettingsSection[] = [];
    if (isIdentidadeDirty) {
      dirty.push("identidade");
    }

    if (isCanaisDirty) {
      dirty.push("canais");
    }

    onDirtySectionsChange(dirty);
  }, [isCanaisDirty, isIdentidadeDirty, onDirtySectionsChange]);

  function handleFieldChange(
    field:
      | "brandColor"
      | "consentDisclosure"
      | "evolutionApiUrl"
      | "evolutionInstanceName"
      | "organizationName"
      | "privacyUrl"
      | "senderAddress"
      | "supportAddress"
      | "termsUrl",
  ) {
    return (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const next = event.target.value;
      setValues((current) => ({ ...current, [field]: next }));
      setFeedback(null);
    };
  }

  function handleDiscard() {
    if (isSaving) {
      return;
    }
    setValues(savedValues);
    setPendingLogoFile(null);
    setPendingRemoveLogo(false);
    setEvolutionApiKey("");
    setClearEvolutionApiKey(false);
    setFeedback(null);
  }

  async function saveChanges() {
    if (isSaving || !isAnyDirty) {
      return;
    }

    setIsSaving(true);
    setFeedback(null);

    try {
      let nextLogoUrl = values.logoUrl;

      if (pendingLogoFile) {
        const formData = new FormData();
        formData.set("logo", pendingLogoFile);
        const logoResponse = await fetch(
          `/api/workspaces/${encodeURIComponent(values.workspaceId)}/logo`,
          {
            body: formData,
            method: "POST",
          },
        );
        const logoPayload = (await logoResponse.json().catch(() => null)) as {
          error?: string;
          logoUrl?: string;
        } | null;

        if (!logoResponse.ok || !logoPayload?.logoUrl) {
          setFeedback({
            message:
              logoPayload?.error ?? "Não foi possível enviar o logotipo.",
            tone: "error",
          });
          return;
        }

        nextLogoUrl = logoPayload.logoUrl;
      } else if (pendingRemoveLogo) {
        const logoResponse = await fetch(
          `/api/workspaces/${encodeURIComponent(values.workspaceId)}/logo`,
          { method: "DELETE" },
        );

        if (!logoResponse.ok) {
          setFeedback({
            message: "Não foi possível remover o logotipo.",
            tone: "error",
          });
          return;
        }

        nextLogoUrl = null;
      }

      const response = await fetch(
        `/api/workspaces/${encodeURIComponent(values.workspaceId)}/settings`,
        {
          body: JSON.stringify({
            brandColor: values.brandColor,
            clearEvolutionApiKey,
            consentDisclosure: values.consentDisclosure,
            ...(evolutionApiKey.trim()
              ? { evolutionApiKey: evolutionApiKey.trim() }
              : {}),
            evolutionApiUrl: values.evolutionApiUrl,
            evolutionInstanceName: values.evolutionInstanceName,
            organizationName: values.organizationName,
            privacyUrl: values.privacyUrl,
            senderAddress: values.senderAddress,
            supportAddress: values.supportAddress,
            termsUrl: values.termsUrl,
          }),
          headers: { "content-type": "application/json" },
          method: "PUT",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        settings?: WorkspaceSettingsView;
      } | null;

      if (!response.ok || !payload?.settings) {
        setFeedback({
          message:
            payload?.error ??
            "Não foi possível salvar as configurações da empresa.",
          tone: "error",
        });
        return;
      }

      const mergedSettings: WorkspaceSettingsView = {
        ...payload.settings,
        logoUrl: nextLogoUrl ?? payload.settings.logoUrl,
      };
      setValues(mergedSettings);
      setSavedValues(mergedSettings);
      setPendingLogoFile(null);
      setPendingRemoveLogo(false);
      setEvolutionApiKey("");
      setClearEvolutionApiKey(false);
      setFeedback({
        message: `Configurações de "${workspaceName}" salvas com sucesso.`,
        tone: "success",
      });
      router.refresh();
    } catch {
      setFeedback({
        message: "Erro de comunicação ao salvar as configurações.",
        tone: "error",
      });
    } finally {
      setIsSaving(false);
    }
  }

  function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void saveChanges();
  }

  function handleLogoSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || isSaving) {
      return;
    }

    if (file.size > MAX_LOGO_BYTES) {
      setFeedback({
        message: "O logotipo deve ter 512 KB ou menos.",
        tone: "error",
      });
      return;
    }

    setPendingLogoFile(file);
    setPendingRemoveLogo(false);
    setFeedback(null);
  }

  function handleLogoRemove() {
    if (isSaving) {
      return;
    }

    if (pendingLogoFile) {
      setPendingLogoFile(null);
      setFeedback(null);
      return;
    }

    setPendingRemoveLogo(true);
    setFeedback(null);
  }

  if (activeSection === "hidden") {
    return null;
  }

  const stagedWorkspaceLogo = pendingLogoPreviewUrl
    ? pendingLogoPreviewUrl
    : pendingRemoveLogo
      ? null
      : values.logoUrl;
  const effectiveLogoPreview =
    stagedWorkspaceLogo ?? values.globalDefaults.logoUrl ?? null;

  const formCard = (
    <section
      className={
        isAnyDirty
          ? "panel space-y-6 p-6 pb-20 sm:p-8 sm:pb-24"
          : "panel space-y-6 p-6 sm:p-8"
      }
    >
      <div className="space-y-2">
        <p className="section-eyebrow">Empresa / Workspace: {workspaceName}</p>
        <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
          {activeSection === "identidade"
            ? "Identidade & Marca"
            : "Canais de Envio"}
        </h2>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          {activeSection === "identidade"
            ? "Personalize nome, logotipo, cor primária e textos legais aplicados exclusivamente aos envelopes e páginas públicas desta empresa. Campos vazios herdam o padrão global do sistema."
            : "Configure remetente de e-mail, endereço de suporte e instância Evolution/WhatsApp próprios desta empresa. Campos vazios herdam o padrão global."}
        </p>
      </div>

      {feedback ? (
        <p
          className={`notice ${
            feedback.tone === "success" ? "notice-success" : "notice-danger"
          }`}
          role={feedback.tone === "error" ? "alert" : "status"}
        >
          {feedback.message}
        </p>
      ) : null}

      <form className="space-y-6" noValidate onSubmit={handleSave}>
        {activeSection === "identidade" ? (
          <>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <InheritedBadge
                  disabled={isSaving}
                  fallbackValue={values.globalDefaults.organizationName}
                  inherited={values.organizationName.trim().length === 0}
                  onRestore={() => {
                    setValues((current) => ({
                      ...current,
                      organizationName: "",
                    }));
                    setFeedback(null);
                  }}
                />
              </div>
              <div className="max-w-xl">
                <FieldShell
                  disabled={isSaving}
                  helper="Exibido nos e-mails, na tela pública de assinatura e na verificação de documentos desta empresa."
                  label="Nome da empresa"
                  name="workspace-organization-name"
                  onChange={handleFieldChange("organizationName")}
                  placeholder={values.globalDefaults.organizationName}
                  readOnly={false}
                  value={values.organizationName}
                />
              </div>
            </div>

            <div className="space-y-4 border-t border-(--border) pt-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-(--fg)">
                  Logotipo da empresa
                </h3>
                <InheritedBadge
                  disabled={isSaving}
                  inherited={stagedWorkspaceLogo === null}
                  onRestore={
                    stagedWorkspaceLogo !== null ? handleLogoRemove : undefined
                  }
                />
              </div>
              <div className="flex flex-wrap items-center gap-4">
                {effectiveLogoPreview ? (
                  <div className="flex h-16 items-center rounded-xl border border-(--border) bg-(--paper) px-4">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      alt={`Logotipo de ${workspaceName}`}
                      className="max-h-10 max-w-44 object-contain"
                      src={effectiveLogoPreview}
                    />
                  </div>
                ) : (
                  <p className="text-sm text-(--secondary)">
                    Nenhum logotipo configurado.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <input
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={handleLogoSelect}
                    ref={fileInputRef}
                    type="file"
                  />
                  <ShellButton
                    disabled={isSaving}
                    onClick={() => fileInputRef.current?.click()}
                    type="button"
                    variant="secondary"
                  >
                    {stagedWorkspaceLogo ? "Trocar logotipo" : "Enviar logotipo"}
                  </ShellButton>
                  {stagedWorkspaceLogo ? (
                    <ShellButton
                      disabled={isSaving}
                      onClick={handleLogoRemove}
                      type="button"
                      variant="ghost"
                    >
                      Remover e herdar global
                    </ShellButton>
                  ) : null}
                </div>
              </div>
              <p className="text-xs text-(--tertiary)">
                PNG, JPEG ou WebP de até 512 KB.
                {pendingLogoFile
                  ? ` Novo arquivo selecionado (${pendingLogoFile.name}) — clique em Salvar alterações para aplicar.`
                  : pendingRemoveLogo
                    ? " Remoção pendente — clique em Salvar alterações para confirmar."
                    : ""}
              </p>
            </div>

            <div className="space-y-3 border-t border-(--border) pt-6">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-extrabold text-(--fg)">
                  Cor primária
                </h3>
                <InheritedBadge
                  disabled={isSaving}
                  fallbackValue={values.globalDefaults.brandColor || "Padrão"}
                  inherited={values.brandColor.trim().length === 0}
                  onRestore={() => {
                    setValues((current) => ({ ...current, brandColor: "" }));
                    setFeedback(null);
                  }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  aria-label="Seletor de cor primária"
                  className="h-11 w-14 cursor-pointer rounded-xl border border-(--border) bg-(--paper) p-1"
                  disabled={isSaving}
                  onChange={(event) => {
                    setValues((current) => ({
                      ...current,
                      brandColor: event.target.value,
                    }));
                    setFeedback(null);
                  }}
                  type="color"
                  value={
                    /^#[0-9a-fA-F]{6}$/.test(values.brandColor)
                      ? values.brandColor
                      : /^#[0-9a-fA-F]{6}$/.test(
                            values.globalDefaults.brandColor,
                          )
                        ? values.globalDefaults.brandColor
                        : "#4f46e5"
                  }
                />
                <div className="w-44">
                  <FieldShell
                    disabled={isSaving}
                    label="Hexadecimal"
                    name="workspace-brand-color"
                    onChange={handleFieldChange("brandColor")}
                    placeholder={values.globalDefaults.brandColor || "#4f46e5"}
                    readOnly={false}
                    value={values.brandColor}
                  />
                </div>
                {values.brandColor ? (
                  <ShellButton
                    disabled={isSaving}
                    onClick={() =>
                      setValues((current) => ({ ...current, brandColor: "" }))
                    }
                    type="button"
                    variant="ghost"
                  >
                    Usar padrão global
                  </ShellButton>
                ) : null}
              </div>
            </div>

            <div className="space-y-4 border-t border-(--border) pt-6">
              <h3 className="text-base font-extrabold text-(--fg)">
                Links legais
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <InheritedBadge
                    disabled={isSaving}
                    fallbackValue={values.globalDefaults.termsUrl || undefined}
                    inherited={values.termsUrl.trim().length === 0}
                    onRestore={() => {
                      setValues((current) => ({ ...current, termsUrl: "" }));
                      setFeedback(null);
                    }}
                  />
                  <FieldShell
                    disabled={isSaving}
                    label="URL dos Termos de Uso"
                    name="workspace-terms-url"
                    onChange={handleFieldChange("termsUrl")}
                    placeholder={
                      values.globalDefaults.termsUrl ||
                      "https://empresa.com.br/termos"
                    }
                    readOnly={false}
                    value={values.termsUrl}
                  />
                </div>
                <div className="space-y-1.5">
                  <InheritedBadge
                    disabled={isSaving}
                    fallbackValue={values.globalDefaults.privacyUrl || undefined}
                    inherited={values.privacyUrl.trim().length === 0}
                    onRestore={() => {
                      setValues((current) => ({ ...current, privacyUrl: "" }));
                      setFeedback(null);
                    }}
                  />
                  <FieldShell
                    disabled={isSaving}
                    label="URL da Política de Privacidade"
                    name="workspace-privacy-url"
                    onChange={handleFieldChange("privacyUrl")}
                    placeholder={
                      values.globalDefaults.privacyUrl ||
                      "https://empresa.com.br/privacidade"
                    }
                    readOnly={false}
                    value={values.privacyUrl}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3 border-t border-(--border) pt-6">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-extrabold text-(--fg)">
                  Texto de consentimento antes da assinatura
                </h3>
                <InheritedBadge
                  disabled={isSaving}
                  inherited={values.consentDisclosure.trim().length === 0}
                  onRestore={() => {
                    setValues((current) => ({
                      ...current,
                      consentDisclosure: "",
                    }));
                    setFeedback(null);
                  }}
                />
              </div>
              <Field className="gap-2 text-sm">
                <FieldLabel
                  className="text-[0.8125rem] font-semibold text-(--secondary)"
                  htmlFor="workspace-consent-disclosure"
                >
                  Texto de consentimento
                </FieldLabel>
                <Textarea
                  className="min-h-40"
                  disabled={isSaving}
                  id="workspace-consent-disclosure"
                  maxLength={6000}
                  name="workspace-consent-disclosure"
                  onChange={handleFieldChange("consentDisclosure")}
                  placeholder="Deixe vazio para herdar o texto global."
                  value={values.consentDisclosure}
                />
                <FieldDescription className="text-xs leading-5 text-(--tertiary)">
                  Suporta parágrafos separados por linha em branco, títulos com
                  ## e placeholders {"{sender}"} e {"{contact}"}.
                </FieldDescription>
              </Field>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-4">
              <h3 className="text-base font-extrabold text-(--fg)">
                Endereços de e-mail
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <InheritedBadge
                    disabled={isSaving}
                    fallbackValue={values.globalDefaults.senderAddress}
                    inherited={values.senderAddress.trim().length === 0}
                    onRestore={() => {
                      setValues((current) => ({
                        ...current,
                        senderAddress: "",
                      }));
                      setFeedback(null);
                    }}
                  />
                  <FieldShell
                    disabled={isSaving}
                    helper="Deve usar um domínio verificado no provedor de e-mail (Resend)."
                    label="Remetente de e-mail (From)"
                    name="workspace-sender-address"
                    onChange={handleFieldChange("senderAddress")}
                    placeholder={
                      values.globalDefaults.senderAddress ||
                      "assinaturas@empresa.com.br"
                    }
                    readOnly={false}
                    type="email"
                    value={values.senderAddress}
                  />
                </div>
                <div className="space-y-1.5">
                  <InheritedBadge
                    disabled={isSaving}
                    fallbackValue={values.globalDefaults.supportAddress}
                    inherited={values.supportAddress.trim().length === 0}
                    onRestore={() => {
                      setValues((current) => ({
                        ...current,
                        supportAddress: "",
                      }));
                      setFeedback(null);
                    }}
                  />
                  <FieldShell
                    disabled={isSaving}
                    helper="Usado como Reply-To e exibido aos signatários."
                    label="E-mail de suporte"
                    name="workspace-support-address"
                    onChange={handleFieldChange("supportAddress")}
                    placeholder={
                      values.globalDefaults.supportAddress ||
                      "suporte@empresa.com.br"
                    }
                    readOnly={false}
                    type="email"
                    value={values.supportAddress}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-4 border-t border-(--border) pt-6">
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-(--fg)">
                  WhatsApp (Evolution API)
                </h3>
                <p className="text-sm text-(--secondary)">
                  Permite direcionar convites, lembretes, conclusões e códigos
                  OTP desta empresa para uma instância WhatsApp dedicada.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <InheritedBadge
                    disabled={isSaving}
                    fallbackValue={values.globalDefaults.evolutionInstanceName}
                    inherited={values.evolutionInstanceName.trim().length === 0}
                    onRestore={() => {
                      setValues((current) => ({
                        ...current,
                        evolutionInstanceName: "",
                      }));
                      setFeedback(null);
                    }}
                  />
                  <FieldShell
                    disabled={isSaving}
                    label="Nome da instância Evolution"
                    name="workspace-evolution-instance"
                    onChange={handleFieldChange("evolutionInstanceName")}
                    placeholder={
                      values.globalDefaults.evolutionInstanceName ||
                      "ex.: empresa-b"
                    }
                    readOnly={false}
                    value={values.evolutionInstanceName}
                  />
                </div>
                <div className="space-y-1.5">
                  <InheritedBadge
                    disabled={isSaving}
                    fallbackValue={values.globalDefaults.evolutionApiUrl}
                    inherited={values.evolutionApiUrl.trim().length === 0}
                    onRestore={() => {
                      setValues((current) => ({
                        ...current,
                        evolutionApiUrl: "",
                      }));
                      setFeedback(null);
                    }}
                  />
                  <FieldShell
                    disabled={isSaving}
                    label="URL da Evolution API (opcional)"
                    name="workspace-evolution-url"
                    onChange={handleFieldChange("evolutionApiUrl")}
                    placeholder={
                      values.globalDefaults.evolutionApiUrl ||
                      "https://evolution.suaempresa.com.br"
                    }
                    readOnly={false}
                    value={values.evolutionApiUrl}
                  />
                </div>
              </div>

              <div className="max-w-xl space-y-2">
                <InheritedBadge
                  disabled={isSaving}
                  fallbackValue={
                    values.globalDefaults.hasEvolutionApiKey
                      ? "Chave global configurada"
                      : "Não configurada"
                  }
                  inherited={
                    !values.hasEvolutionApiKey || clearEvolutionApiKey
                  }
                  onRestore={() => {
                    setClearEvolutionApiKey(true);
                    setEvolutionApiKey("");
                    setFeedback(null);
                  }}
                />
                <FieldShell
                  disabled={isSaving}
                  helper={
                    values.hasEvolutionApiKey && !clearEvolutionApiKey
                      ? "Uma chave criptografada própria já está salva. Preencha apenas para substituí-la."
                      : "Opcional. Deixe vazio para herdar EVOLUTION_API_KEY global."
                  }
                  label="API Key da Evolution (opcional)"
                  name="workspace-evolution-key"
                  onChange={(event) => {
                    setEvolutionApiKey(event.target.value);
                    setClearEvolutionApiKey(false);
                    setFeedback(null);
                  }}
                  placeholder={
                    values.hasEvolutionApiKey && !clearEvolutionApiKey
                      ? "••••••••••••••••"
                      : "Cole a API Key da instância"
                  }
                  readOnly={false}
                  type="password"
                  value={evolutionApiKey}
                />
                {values.hasEvolutionApiKey && !clearEvolutionApiKey ? (
                  <ShellButton
                    disabled={isSaving}
                    onClick={() => {
                      setClearEvolutionApiKey(true);
                      setEvolutionApiKey("");
                    }}
                    type="button"
                    variant="ghost"
                  >
                    Remover chave própria e herdar global
                  </ShellButton>
                ) : null}
              </div>
            </div>
          </>
        )}

        <button className="sr-only" type="submit">
          Salvar configurações de {workspaceName}
        </button>
      </form>
    </section>
  );

  return (
    <>
      {activeSection === "identidade" ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_24rem]">
          {formCard}
          <BrandingLivePreview
            brandColor={values.brandColor}
            consentDisclosure={values.consentDisclosure}
            globalDefaults={{
              ...values.globalDefaults,
              defaultConsentDisclosure: values.defaultConsentDisclosure,
            }}
            isDirty={isIdentidadeDirty}
            logoPreviewUrl={stagedWorkspaceLogo}
            organizationName={values.organizationName}
            privacyUrl={values.privacyUrl}
            senderAddress={values.senderAddress}
            supportAddress={values.supportAddress}
            termsUrl={values.termsUrl}
          />
        </div>
      ) : (
        formCard
      )}

      <StickySaveBar
        isDirty={isAnyDirty}
        isSaving={isSaving}
        onDiscard={handleDiscard}
        onSave={() => void saveChanges()}
      />
    </>
  );
}
