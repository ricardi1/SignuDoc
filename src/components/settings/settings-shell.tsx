"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { useBranding } from "@/components/layout/branding-provider";
import { FieldShell, ShellButton } from "@/components/shared/form-shell";
import { PageHeader } from "@/components/shared/page-header";
import { UserAvatar } from "@/components/shared/UserAvatar";
import { SessionsPanel } from "@/components/settings/sessions-panel";
import { StickySaveBar } from "@/components/settings/StickySaveBar";
import { TwoFactorPanel } from "@/components/settings/two-factor-panel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  describePasswordRefusal,
  newPasswordLengthError,
  PASSWORD_TOO_SHORT_MESSAGE,
} from "@/lib/password-messages";
import { updatePasswordSchema } from "@/lib/schemas/auth";

const CLOSURE_CONFIRMATION_PHRASE = "close my account";
const GENERIC_ERROR_MESSAGE = "Algo deu errado. Tente novamente.";

type SettingsShellProps = {
  /** Why this account cannot be closed; shown in place of the button. */
  closureBlockedReason?: string | null;
  hideHeader?: boolean;
  initialAvatarUrl?: string | null;
  initialProfile?: ProfileValues;
  onDirtyChange?: (dirty: boolean) => void;
  twoFactor?: {
    enabled: boolean;
    hasPassword?: boolean;
    required: boolean;
    ssoProviderName?: string | null;
  };
};

type FeedbackTone = "error" | "success";

type FeedbackMessage = {
  message: string;
  tone: FeedbackTone;
} | null;

type ProfileValues = {
  email: string;
  fullName: string;
};

type PasswordValues = {
  currentPassword: string;
  newPassword: string;
};

type ProfileErrors = Partial<Record<keyof ProfileValues, string>>;
type PasswordErrors = Partial<Record<keyof PasswordValues, string>>;

type PendingAction = "closure" | "password" | "profile" | "reset" | null;

type ApiErrorPayload = {
  error?:
    | string
    | {
        message?: string;
      };
  fieldErrors?: Partial<Record<string, string>>;
  message?: string;
} | null;

const defaultProfileValues: ProfileValues = {
  email: "",
  fullName: "",
};

const defaultPasswordValues: PasswordValues = {
  currentPassword: "",
  newPassword: "",
};

function trimProfileValues(values: ProfileValues): ProfileValues {
  return {
    email: values.email.trim(),
    fullName: values.fullName.trim(),
  };
}

function validateProfileValues(values: ProfileValues): ProfileErrors {
  const errors: ProfileErrors = {};

  if (values.fullName.length === 0) {
    errors.fullName = "Informe seu nome completo";
  }

  if (values.email.length === 0 || !values.email.includes("@")) {
    errors.email = "Informe um endereço de e-mail válido";
  }

  return errors;
}

function validatePasswordValues(values: PasswordValues): PasswordErrors {
  const validationResult = updatePasswordSchema.safeParse(values);

  if (validationResult.success) {
    return {};
  }

  const errors: PasswordErrors = {};

  for (const issue of validationResult.error.issues) {
    const field = issue.path[0];

    if (field === "currentPassword") {
      errors.currentPassword = "Informe sua senha atual";
    }

    if (field === "newPassword") {
      errors.newPassword =
        newPasswordLengthError(values.newPassword) ??
        PASSWORD_TOO_SHORT_MESSAGE;
    }
  }

  return errors;
}

async function readApiPayload(response: Response): Promise<ApiErrorPayload> {
  return (await response.json().catch(() => null)) as ApiErrorPayload;
}

function extractApiErrorMessage(payload: ApiErrorPayload): string {
  if (!payload) {
    return GENERIC_ERROR_MESSAGE;
  }

  if (typeof payload.error === "string" && payload.error.trim()) {
    return payload.error;
  }

  if (
    payload.error &&
    typeof payload.error === "object" &&
    typeof payload.error.message === "string" &&
    payload.error.message.trim()
  ) {
    return payload.error.message;
  }

  if (typeof payload.message === "string" && payload.message.trim()) {
    return payload.message;
  }

  return GENERIC_ERROR_MESSAGE;
}

function isDuplicateEmailMessage(message: string) {
  const normalizedMessage = message.toLowerCase();

  return (
    normalizedMessage.includes("already registered") ||
    normalizedMessage.includes("already in use")
  );
}

function isInvalidPasswordMessage(message: string) {
  return message.toLowerCase().includes("invalid password");
}

function isNoOpEmailChangeMessage(message: string) {
  const normalizedMessage = message.toLowerCase();

  return (
    normalizedMessage.includes("email is the same") ||
    normalizedMessage.includes("already verified")
  );
}

export function SettingsShell({
  closureBlockedReason = null,
  hideHeader = false,
  initialAvatarUrl = null,
  initialProfile = defaultProfileValues,
  onDirtyChange,
  twoFactor = {
    enabled: false,
    hasPassword: true,
    required: false,
    ssoProviderName: null,
  },
}: SettingsShellProps) {
  const router = useRouter();
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const closureCopy = useClosureCopy();
  const [avatarUrl, setAvatarUrl] = useState<string | null>(initialAvatarUrl);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState<string | null>(null);
  const [isUpdatingAvatar, setIsUpdatingAvatar] = useState(false);
  const [profileValues, setProfileValues] = useState(initialProfile);
  const [savedProfileValues, setSavedProfileValues] = useState(initialProfile);
  const [profileErrors, setProfileErrors] = useState<ProfileErrors>({});
  const [passwordValues, setPasswordValues] = useState(defaultPasswordValues);
  const [passwordErrors, setPasswordErrors] = useState<PasswordErrors>({});
  const [feedback, setFeedback] = useState<FeedbackMessage>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [isClosureDialogOpen, setIsClosureDialogOpen] = useState(false);
  const [closureConfirmation, setClosureConfirmation] = useState("");

  const isBusy = pendingAction !== null;
  const isProfileDirty =
    profileValues.fullName.trim() !== savedProfileValues.fullName.trim() ||
    profileValues.email.trim().toLowerCase() !==
      savedProfileValues.email.trim().toLowerCase();
  const isPasswordDirty =
    passwordValues.currentPassword.length > 0 ||
    passwordValues.newPassword.length > 0;
  const isDirty = isProfileDirty || isPasswordDirty;

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  function handleDiscardChanges() {
    if (isBusy) {
      return;
    }
    setProfileValues(savedProfileValues);
    setProfileErrors({});
    setPasswordValues(defaultPasswordValues);
    setPasswordErrors({});
    setFeedback(null);
  }

  useEffect(() => {
    if (!isDirty) {
      return;
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);
  const isClosureConfirmationValid =
    closureConfirmation.trim().toLowerCase() === CLOSURE_CONFIRMATION_PHRASE;

  function handleProfileChange(field: keyof ProfileValues) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value;

      setProfileValues((currentValues) => ({
        ...currentValues,
        [field]: nextValue,
      }));
      setProfileErrors((currentErrors) => ({
        ...currentErrors,
        [field]: undefined,
      }));
      setFeedback(null);
    };
  }

  function handlePasswordChange(field: keyof PasswordValues) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value;

      setPasswordValues((currentValues) => ({
        ...currentValues,
        [field]: nextValue,
      }));
      setPasswordErrors((currentErrors) => ({
        ...currentErrors,
        [field]: undefined,
      }));
      setFeedback(null);
    };
  }

  async function handleProfileSubmit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();

    if (isBusy) {
      return;
    }

    const trimmedValues = trimProfileValues(profileValues);
    const nextErrors = validateProfileValues(trimmedValues);

    if (Object.keys(nextErrors).length > 0) {
      setProfileValues(trimmedValues);
      setProfileErrors(nextErrors);
      setFeedback(null);
      return;
    }

    setProfileValues(trimmedValues);
    setProfileErrors({});
    setFeedback(null);
    setPendingAction("profile");

    try {
      const nameChanged =
        trimmedValues.fullName !== savedProfileValues.fullName;
      const emailChanged =
        trimmedValues.email.trim().toLowerCase() !==
        savedProfileValues.email.trim().toLowerCase();
      let nextSavedProfile = savedProfileValues;

      if (nameChanged) {
        const response = await fetch("/api/account/profile", {
          body: JSON.stringify({
            email: savedProfileValues.email,
            fullName: trimmedValues.fullName,
          }),
          headers: {
            "content-type": "application/json",
          },
          method: "PATCH",
        });
        const payload = await readApiPayload(response);

        if (!response.ok) {
          const fieldErrors = payload?.fieldErrors ?? {};
          const errorMessage = extractApiErrorMessage(payload);

          setProfileErrors({
            email:
              typeof fieldErrors.email === "string"
                ? fieldErrors.email
                : isDuplicateEmailMessage(errorMessage)
                  ? "Este e-mail já está cadastrado"
                  : undefined,
            fullName:
              typeof fieldErrors.fullName === "string"
                ? fieldErrors.fullName
                : undefined,
          });
          setFeedback({
            message:
              typeof fieldErrors.email === "string" ||
              typeof fieldErrors.fullName === "string"
                ? "Corrija os campos destacados."
                : errorMessage,
            tone: "error",
          });
          return;
        }

        nextSavedProfile = {
          email: savedProfileValues.email,
          fullName: trimmedValues.fullName,
        };
        setSavedProfileValues(nextSavedProfile);
      }

      if (emailChanged) {
        const response = await fetch("/api/auth/change-email", {
          body: JSON.stringify({
            callbackURL: `${window.location.origin}/account`,
            newEmail: trimmedValues.email,
          }),
          headers: {
            "content-type": "application/json",
          },
          method: "POST",
        });
        const payload = await readApiPayload(response);

        if (!response.ok) {
          const errorMessage = extractApiErrorMessage(payload);

          setProfileErrors({
            email: isDuplicateEmailMessage(errorMessage)
              ? "Este e-mail já está cadastrado"
              : isNoOpEmailChangeMessage(errorMessage)
                ? "Informe um endereço de e-mail diferente"
                : undefined,
            fullName: undefined,
          });
          setProfileValues({
            email: trimmedValues.email,
            fullName: nextSavedProfile.fullName,
          });
          setFeedback({
            message:
              isDuplicateEmailMessage(errorMessage) ||
              isNoOpEmailChangeMessage(errorMessage)
                ? "Corrija os campos destacados."
                : errorMessage,
            tone: "error",
          });
          return;
        }

        setProfileValues(nextSavedProfile);
        setProfileErrors({});
        setFeedback({
          message: nameChanged
            ? "Perfil atualizado. Se a alteração de e-mail puder prosseguir, você receberá os próximos passos por e-mail."
            : "Se a alteração de e-mail puder prosseguir, você receberá os próximos passos por e-mail.",
          tone: "success",
        });
        return;
      }

      setProfileValues(nextSavedProfile);
      setProfileErrors({});
      setFeedback({
        message: "Perfil atualizado.",
        tone: "success",
      });
    } catch {
      setFeedback({
        message: GENERIC_ERROR_MESSAGE,
        tone: "error",
      });
    } finally {
      setPendingAction(null);
    }
  }

  async function handlePasswordSubmit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();

    if (isBusy) {
      return;
    }

    const nextErrors = validatePasswordValues(passwordValues);

    if (Object.keys(nextErrors).length > 0) {
      setPasswordErrors(nextErrors);
      setFeedback(null);
      return;
    }

    setPasswordErrors({});
    setFeedback(null);
    setPendingAction("password");

    try {
      const response = await fetch("/api/auth/change-password", {
        body: JSON.stringify({
          ...passwordValues,
          revokeOtherSessions: true,
        }),
        headers: {
          "content-type": "application/json",
        },
        method: "POST",
      });
      const payload = await readApiPayload(response);

      if (!response.ok) {
        const errorMessage = extractApiErrorMessage(payload);
        const newPasswordError =
          describePasswordRefusal({ message: errorMessage }) ?? undefined;
        const invalidCurrentPassword = isInvalidPasswordMessage(errorMessage);

        setPasswordErrors({
          currentPassword: invalidCurrentPassword
            ? "A senha atual está incorreta"
            : undefined,
          newPassword: newPasswordError,
        });
        setFeedback({
          message:
            invalidCurrentPassword || newPasswordError
              ? "Corrija os campos destacados."
              : errorMessage,
          tone: "error",
        });
        return;
      }

      setPasswordValues(defaultPasswordValues);
      setPasswordErrors({});
      setFeedback({
        message: "Senha atualizada.",
        tone: "success",
      });
    } catch {
      setFeedback({
        message: GENERIC_ERROR_MESSAGE,
        tone: "error",
      });
    } finally {
      setPendingAction(null);
    }
  }

  async function handleResetPasswordLink() {
    if (isBusy) {
      return;
    }

    const trimmedProfileValues = trimProfileValues(profileValues);
    const nextErrors = validateProfileValues(trimmedProfileValues);

    if (nextErrors.email) {
      setProfileValues(trimmedProfileValues);
      setProfileErrors((currentErrors) => ({
        ...currentErrors,
        email: nextErrors.email,
      }));
      setFeedback(null);
      return;
    }

    setProfileValues(trimmedProfileValues);
    setProfileErrors((currentErrors) => ({
      ...currentErrors,
      email: undefined,
    }));
    setFeedback(null);
    setPendingAction("reset");

    try {
      const response = await fetch("/api/auth/request-password-reset", {
        body: JSON.stringify({
          email: trimmedProfileValues.email,
          redirectTo: `${window.location.origin}/login`,
        }),
        headers: {
          "content-type": "application/json",
        },
        method: "POST",
      });
      const payload = await readApiPayload(response);

      if (!response.ok) {
        setFeedback({
          message: extractApiErrorMessage(payload),
          tone: "error",
        });
        return;
      }

      setFeedback({
        message: "Link de redefinição de senha enviado.",
        tone: "success",
      });
    } catch {
      setFeedback({
        message: GENERIC_ERROR_MESSAGE,
        tone: "error",
      });
    } finally {
      setPendingAction(null);
    }
  }

  function openClosureDialog() {
    if (isBusy) {
      return;
    }

    setClosureConfirmation("");
    setFeedback(null);
    setIsClosureDialogOpen(true);
  }

  function closeClosureDialog() {
    if (pendingAction === "closure") {
      return;
    }

    setClosureConfirmation("");
    setIsClosureDialogOpen(false);
  }

  async function handleClosureSubmit() {
    if (pendingAction === "closure" || !isClosureConfirmationValid) {
      return;
    }

    setFeedback(null);
    setPendingAction("closure");

    try {
      const response = await fetch("/api/account/closure-request", {
        body: JSON.stringify({
          confirmation: CLOSURE_CONFIRMATION_PHRASE,
        }),
        headers: {
          "content-type": "application/json",
        },
        method: "POST",
      });
      const payload = await readApiPayload(response);

      if (!response.ok) {
        setFeedback({
          message: extractApiErrorMessage(payload),
          tone: "error",
        });
        return;
      }

      setClosureConfirmation("");
      setIsClosureDialogOpen(false);
      setFeedback({
        message:
          "Recebemos sua solicitação. Baixe todos os documentos que deseja manter em até 30 dias.",
        tone: "success",
      });
    } catch {
      setFeedback({
        message: GENERIC_ERROR_MESSAGE,
        tone: "error",
      });
    } finally {
      setPendingAction(null);
    }
  }

  async function handleAvatarSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || isUpdatingAvatar) {
      return;
    }

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      setFeedback({
        message: "Formato inválido. Use uma imagem JPEG, PNG ou WebP.",
        tone: "error",
      });
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setFeedback({
        message: "A foto de perfil deve ter no máximo 2 MB.",
        tone: "error",
      });
      return;
    }

    const tempUrl = URL.createObjectURL(file);
    setAvatarPreviewUrl(tempUrl);
    setIsUpdatingAvatar(true);
    setFeedback(null);

    try {
      const formData = new FormData();
      formData.set("file", file);
      const response = await fetch("/api/account/avatar", {
        body: formData,
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        avatarUrl?: string;
        error?: string;
      } | null;

      if (!response.ok || !payload?.avatarUrl) {
        setFeedback({
          message:
            payload?.error ?? "Não foi possível salvar a foto de perfil.",
          tone: "error",
        });
        return;
      }

      setAvatarUrl(payload.avatarUrl);
      setFeedback({
        message: "Foto de perfil atualizada com sucesso.",
        tone: "success",
      });
      router.refresh();
    } catch {
      setFeedback({
        message: "Erro ao enviar a foto de perfil.",
        tone: "error",
      });
    } finally {
      URL.revokeObjectURL(tempUrl);
      setAvatarPreviewUrl(null);
      setIsUpdatingAvatar(false);
    }
  }

  async function handleAvatarRemove() {
    if (isUpdatingAvatar || !avatarUrl) {
      return;
    }

    setIsUpdatingAvatar(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/account/avatar", {
        method: "DELETE",
      });

      if (!response.ok) {
        setFeedback({
          message: "Não foi possível remover a foto de perfil.",
          tone: "error",
        });
        return;
      }

      setAvatarUrl(null);
      setFeedback({
        message: "Foto de perfil removida.",
        tone: "success",
      });
      router.refresh();
    } catch {
      setFeedback({
        message: "Erro ao remover a foto de perfil.",
        tone: "error",
      });
    } finally {
      setIsUpdatingAvatar(false);
    }
  }

  async function handleSaveAll() {
    if (isBusy) {
      return;
    }
    if (isProfileDirty) {
      await handleProfileSubmit();
    }
    if (isPasswordDirty) {
      await handlePasswordSubmit();
    }
  }

  return (
    <div className={isDirty ? "space-y-5 pb-20" : "space-y-5"}>
      {!hideHeader ? (
        <PageHeader
          description="Gerencie seus dados pessoais e credenciais de acesso."
          title="Minha Conta"
        />
      ) : null}

      {feedback ? <SettingsFeedback feedback={feedback} /> : null}

      <section data-animate="enter" data-animate-delay="1">
        <div className="space-y-5">
          <div className="panel space-y-5 p-6 sm:p-8">
            <SectionHeading title="Dados Pessoais" />

            {/* Foto de Perfil */}
            <div className="flex flex-wrap items-center gap-5 border-b border-(--border) pb-5">
              <UserAvatar
                avatarUrl={avatarPreviewUrl ?? avatarUrl}
                name={profileValues.fullName || profileValues.email}
                size="xl"
              />
              <div className="space-y-2">
                <p className="text-sm font-bold text-(--fg)">Foto de perfil</p>
                <p className="text-xs text-(--secondary)">
                  JPEG, PNG ou WebP de até 2 MB. Exibida no cabeçalho e na lista
                  de membros.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <input
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(event) => void handleAvatarSelect(event)}
                    ref={avatarInputRef}
                    type="file"
                  />
                  <ShellButton
                    disabled={isUpdatingAvatar}
                    loading={isUpdatingAvatar}
                    onClick={() => avatarInputRef.current?.click()}
                    type="button"
                    variant="secondary"
                  >
                    Alterar foto
                  </ShellButton>
                  {avatarUrl ? (
                    <ShellButton
                      disabled={isUpdatingAvatar}
                      onClick={() => void handleAvatarRemove()}
                      type="button"
                      variant="ghost"
                    >
                      Remover foto
                    </ShellButton>
                  ) : null}
                </div>
              </div>
            </div>

            <form className="space-y-5" onSubmit={handleProfileSubmit}>
              <div className="grid gap-4 sm:grid-cols-2">
                <FieldShell
                  disabled={isBusy}
                  error={profileErrors.fullName}
                  label="Nome completo"
                  name="fullName"
                  onChange={handleProfileChange("fullName")}
                  readOnly={false}
                  value={profileValues.fullName}
                />
                <FieldShell
                  disabled={isBusy}
                  error={profileErrors.email}
                  label="E-mail"
                  name="email"
                  onChange={handleProfileChange("email")}
                  readOnly={false}
                  type="email"
                  value={profileValues.email}
                />
              </div>
              <p className="text-sm leading-6 text-(--secondary)">
                As alterações de e-mail são verificadas primeiro na sua caixa de
                entrada atual e depois na nova caixa de entrada.
              </p>

              <button className="sr-only" type="submit">
                Salvar alterações
              </button>
            </form>
          </div>

          <div className="panel p-6 sm:p-8">
            <div className="space-y-5">
              <SectionHeading title="Segurança & Senha" />

              <form className="space-y-5" onSubmit={handlePasswordSubmit}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FieldShell
                    disabled={isBusy}
                    error={passwordErrors.currentPassword}
                    label="Senha atual"
                    name="currentPassword"
                    onChange={handlePasswordChange("currentPassword")}
                    placeholder="••••••••••"
                    readOnly={false}
                    type="password"
                    value={passwordValues.currentPassword}
                  />
                  <FieldShell
                    disabled={isBusy}
                    error={passwordErrors.newPassword}
                    helper="Deve ter pelo menos 15 caracteres"
                    label="Nova senha"
                    name="newPassword"
                    onChange={handlePasswordChange("newPassword")}
                    placeholder="•••••••••••••••"
                    readOnly={false}
                    type="password"
                    value={passwordValues.newPassword}
                  />
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                  <button className="sr-only" type="submit">
                    Atualizar senha
                  </button>
                  <ShellButton
                    disabled={isBusy}
                    loading={pendingAction === "reset"}
                    onClick={handleResetPasswordLink}
                    variant="secondary"
                  >
                    {pendingAction === "reset"
                      ? "Enviando..."
                      : "Enviar link de redefinição por e-mail"}
                  </ShellButton>
                </div>
              </form>
            </div>
          </div>

          <TwoFactorPanel
            enabled={twoFactor.enabled}
            hasPassword={twoFactor.hasPassword ?? true}
            required={twoFactor.required}
            ssoProviderName={twoFactor.ssoProviderName ?? null}
          />

          <SessionsPanel />

          <div className="panel p-6 sm:p-8">
            <div className="space-y-5">
              <SectionHeading title="Zona de perigo" />
              <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
                {closureCopy}
              </p>
              {closureBlockedReason ? (
                <p className="notice notice-warning max-w-2xl" role="status">
                  {closureBlockedReason}
                </p>
              ) : (
                <ShellButton
                  className="w-fit border-[rgba(180,35,24,0.35)] text-(--danger) hover:border-(--danger) hover:bg-(--danger-soft) hover:text-(--danger)"
                  disabled={isBusy}
                  onClick={openClosureDialog}
                  variant="secondary"
                >
                  Solicitar encerramento da conta
                </ShellButton>
              )}
            </div>
          </div>
        </div>
      </section>

      {isClosureDialogOpen ? (
        <AccountClosureDialog
          confirmationValue={closureConfirmation}
          isReady={isClosureConfirmationValid}
          isSubmitting={pendingAction === "closure"}
          onCancel={closeClosureDialog}
          onChange={setClosureConfirmation}
          onConfirm={handleClosureSubmit}
        />
      ) : null}
      <StickySaveBar
        isDirty={isDirty}
        isSaving={pendingAction === "profile" || pendingAction === "password"}
        onDiscard={handleDiscardChanges}
        onSave={() => void handleSaveAll()}
      />
    </div>
  );
}

function SectionHeading({ title }: Readonly<{ title: string }>) {
  return (
    <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
      {title}
    </h2>
  );
}

function SettingsFeedback({
  feedback,
}: Readonly<{
  feedback: Exclude<FeedbackMessage, null>;
}>) {
  return (
    <section
      className={`notice ${
        feedback.tone === "success" ? "notice-success" : "notice-danger"
      }`}
      role={feedback.tone === "error" ? "alert" : "status"}
    >
      <p>{feedback.message}</p>
    </section>
  );
}

type AccountClosureDialogProps = {
  confirmationValue: string;
  isReady: boolean;
  isSubmitting: boolean;
  onCancel: () => void;
  onChange: (value: string) => void;
  onConfirm: () => void;
};

function useClosureCopy(): string {
  const { hosted, productName } = useBranding();

  return hosted
    ? `Antes de encerrar sua conta, baixe todos os documentos que deseja manter. Após o encerramento, ${productName} mantém uma janela de exportação de 30 dias e, em seguida, exclui seus documentos armazenados, modelos e registros de envelopes. Os signatários mantêm as cópias que receberam por e-mail.`
    : `Antes de encerrar sua conta, baixe todos os documentos que deseja manter. Após 30 dias, seus rascunhos, envelopes não concluídos e modelos serão excluídos. Documentos concluídos e suas trilhas de auditoria permanecem com ${productName}: eles são transferidos para um administrador, pois são registros da organização.`;
}

function AccountClosureDialog({
  confirmationValue,
  isReady,
  isSubmitting,
  onCancel,
  onChange,
  onConfirm,
}: AccountClosureDialogProps) {
  const closureCopy = useClosureCopy();

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isSubmitting) {
          onCancel();
        }
      }}
    >
      <DialogContent className="max-w-lg sm:p-8" showCloseButton={false}>
        <div className="space-y-5">
          <DialogHeader className="space-y-3">
            <DialogTitle>Solicitar encerramento da conta?</DialogTitle>
            <DialogDescription className="text-sm leading-6 text-(--secondary)">
              {closureCopy}
            </DialogDescription>
          </DialogHeader>

          <Field className="gap-2 text-sm">
            <FieldLabel
              className="text-[0.8125rem] font-semibold text-(--secondary)"
              htmlFor="close-account-confirmation"
            >
              Digite &quot;close my account&quot; para confirmar:
            </FieldLabel>
            <Input
              aria-label='Digite "close my account" para confirmar:'
              disabled={isSubmitting}
              id="close-account-confirmation"
              onChange={(event) => onChange(event.target.value)}
              type="text"
              value={confirmationValue}
            />
          </Field>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <ShellButton
              disabled={isSubmitting}
              onClick={onCancel}
              variant="secondary"
            >
              Cancelar
            </ShellButton>
            <ShellButton
              disabled={!isReady}
              loading={isSubmitting}
              onClick={onConfirm}
              variant="danger"
            >
              {isSubmitting ? "Solicitando..." : "Solicitar encerramento"}
            </ShellButton>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
