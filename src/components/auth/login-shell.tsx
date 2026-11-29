"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ChangeEvent, type FormEvent } from "react";

import { useBranding } from "@/components/layout/branding-provider";
import {
  describeSsoError,
  SsoButton,
  type SsoOption,
} from "@/components/auth/sso-button";
import { FieldShell, ShellButton } from "@/components/shared/form-shell";
import { authClient } from "@/lib/auth/client";
import {
  describePasswordRefusal,
  newPasswordLengthError,
  PASSWORD_TOO_LONG_MESSAGE,
  PASSWORD_TOO_SHORT_MESSAGE,
} from "@/lib/password-messages";
import {
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
} from "@/lib/schemas/auth";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const verificationRequiredMessage =
  "Verifique seu e-mail antes de entrar. Confira sua caixa de entrada para um novo link.";

type AuthErrorLike = {
  code?: string;
  message?: string;
};

type LoginFormValues = {
  email: string;
  password: string;
};

type ForgotPasswordFormValues = {
  email: string;
};

type LoginFormErrors = Partial<Record<keyof LoginFormValues, string>>;
type ForgotPasswordFormErrors = Partial<
  Record<keyof ForgotPasswordFormValues, string>
>;

type LoginShellProps = {
  /** "on", "off", or "fallback": off, but a few addresses may still use one. */
  passwordSignIn?: "fallback" | "off" | "on";
  resetError?: string | null;
  resetToken?: string | null;
  sso?: SsoOption | null;
  /** The ?error= single sign-on came back with. */
  ssoError?: string | null;
};

type ForgotPasswordModel = {
  bannerMessage: string | null;
  errors: ForgotPasswordFormErrors;
  isOpen: boolean;
  isSubmitting: boolean;
  successMessage: string | null;
  values: ForgotPasswordFormValues;
};

function createLoginFormValues(): LoginFormValues {
  return {
    email: "",
    password: "",
  };
}

function createForgotPasswordValues(
  email: string,
  trim = false,
): ForgotPasswordFormValues {
  return {
    email: trim ? email.trim() : email,
  };
}

function createForgotPasswordModel(
  email: string,
  overrides: Partial<Omit<ForgotPasswordModel, "values">> = {},
): ForgotPasswordModel {
  return {
    bannerMessage: null,
    errors: {},
    isOpen: false,
    isSubmitting: false,
    successMessage: null,
    values: createForgotPasswordValues(email),
    ...overrides,
  };
}

function trimLoginValues(values: LoginFormValues): LoginFormValues {
  return {
    email: values.email.trim(),
    password: values.password,
  };
}

function trimForgotPasswordValues(
  values: ForgotPasswordFormValues,
): ForgotPasswordFormValues {
  return createForgotPasswordValues(values.email, true);
}

function normalizeAuthErrorMessage(
  error: AuthErrorLike | null | undefined,
): string {
  return error?.message?.trim().toLowerCase() ?? "";
}

export function LoginShell(props: LoginShellProps) {
  return <LiveLoginShell {...props} />;
}

function LiveLoginShell({
  passwordSignIn = "on",
  resetError = null,
  resetToken = null,
  sso = null,
  ssoError = null,
}: LoginShellProps) {
  const router = useRouter();
  const { signupAvailable } = useBranding();
  const [values, setValues] = useState<LoginFormValues>(
    createLoginFormValues(),
  );
  const [errors, setErrors] = useState<LoginFormErrors>({});
  const [bannerMessage, setBannerMessage] = useState<string | null>(
    resetError === "INVALID_TOKEN"
      ? "Este link de redefinição é inválido ou expirou."
      : ssoError
        ? describeSsoError(ssoError, { passwordSignIn })
        : null,
  );
  // With password sign-in off, the form is only shown on request, for the
  // few addresses that keep a password for when single sign-on is down.
  const [showPasswordForm, setShowPasswordForm] = useState(
    passwordSignIn === "on",
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [forgotPassword, setForgotPassword] = useState<ForgotPasswordModel>(
    createForgotPasswordModel(""),
  );
  const [isResendingVerification, setIsResendingVerification] = useState(false);
  const [showResendVerification, setShowResendVerification] = useState(false);
  // The password was right and the account uses two-step sign-in.
  const [needsSecondStep, setNeedsSecondStep] = useState(false);

  function handleChange(field: keyof LoginFormValues) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value;

      setValues((currentValues) => ({
        ...currentValues,
        [field]: nextValue,
      }));
      setErrors((currentErrors) => ({
        ...currentErrors,
        [field]: undefined,
      }));
      setBannerMessage(null);
      setShowResendVerification(false);
    };
  }

  function openForgotPasswordModal() {
    setForgotPassword(
      createForgotPasswordModel(values.email.trim(), { isOpen: true }),
    );
  }

  function closeForgotPasswordModal() {
    if (forgotPassword.isSubmitting) {
      return;
    }

    setForgotPassword(createForgotPasswordModel(values.email.trim()));
  }

  function handleForgotPasswordChange(event: ChangeEvent<HTMLInputElement>) {
    const nextValue = event.target.value;

    setForgotPassword((currentForgotPassword) => ({
      ...currentForgotPassword,
      bannerMessage: null,
      errors: {
        ...currentForgotPassword.errors,
        email: undefined,
      },
      successMessage: null,
      values: createForgotPasswordValues(nextValue),
    }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    const trimmedValues = trimLoginValues({
      email: String(formData.get("login-email") ?? values.email),
      password: String(formData.get("login-password") ?? values.password),
    });
    const validationResult = loginSchema.safeParse(trimmedValues);

    if (!validationResult.success) {
      const nextErrors: LoginFormErrors = {};

      for (const issue of validationResult.error.issues) {
        const field = issue.path[0];

        if (field === "email") {
          nextErrors.email = "Informe um endereço de e-mail válido";
        }

        if (field === "password") {
          nextErrors.password = "Informe sua senha";
        }
      }

      setValues(trimmedValues);
      setErrors(nextErrors);
      setBannerMessage(null);
      return;
    }

    setValues(validationResult.data);
    setErrors({});
    setBannerMessage(null);
    setShowResendVerification(false);
    setIsSubmitting(true);

    const result = await authClient.signIn.email({
      email: validationResult.data.email,
      password: validationResult.data.password,
    });

    if (result.error) {
      const normalizedErrorMessage = normalizeAuthErrorMessage(result.error);

      const errorCode = (result.error as AuthErrorLike).code;

      if (
        errorCode === "SIGN_IN_LOCKED" ||
        errorCode === "PASSWORD_SIGN_IN_OFF"
      ) {
        setBannerMessage(
          result.error.message ??
            "Muitas tentativas incorretas. Tente novamente em 15 minutos.",
        );
      } else if (normalizedErrorMessage.includes("email not verified")) {
        setBannerMessage(verificationRequiredMessage);
        setShowResendVerification(true);
      } else if (
        describePasswordRefusal(result.error) === PASSWORD_TOO_LONG_MESSAGE
      ) {
        // No account has a password this long, so it cannot be right. Say
        // why instead of "Something went wrong" (issue #57).
        setErrors({ password: PASSWORD_TOO_LONG_MESSAGE });
      } else {
        setBannerMessage(
          normalizedErrorMessage.includes("invalid email or password")
            ? "E-mail ou senha inválidos. Tente novamente."
            : "Algo deu errado. Tente novamente.",
        );
      }
      setIsSubmitting(false);
      return;
    }

    if (
      result.data &&
      typeof result.data === "object" &&
      "twoFactorRedirect" in result.data
    ) {
      setNeedsSecondStep(true);
      setIsSubmitting(false);
      return;
    }

    router.replace("/dashboard");
  }

  async function handleForgotPasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (forgotPassword.isSubmitting) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    const trimmedValues = trimForgotPasswordValues({
      email: String(
        formData.get("forgot-password-email") ?? forgotPassword.values.email,
      ),
    });
    const validationResult = forgotPasswordSchema.safeParse(trimmedValues);

    if (!validationResult.success) {
      setForgotPassword((currentForgotPassword) => ({
        ...currentForgotPassword,
        bannerMessage: null,
        errors: {
          email: "Informe um endereço de e-mail válido",
        },
        successMessage: null,
        values: trimmedValues,
      }));
      return;
    }

    setForgotPassword((currentForgotPassword) => ({
      ...currentForgotPassword,
      bannerMessage: null,
      errors: {},
      isSubmitting: true,
      successMessage: null,
      values: validationResult.data,
    }));

    const result = await authClient.requestPasswordReset({
      email: validationResult.data.email,
      redirectTo: `${window.location.origin}/login`,
    });

    setForgotPassword((currentForgotPassword) => ({
      ...currentForgotPassword,
      bannerMessage: result.error
        ? "Não foi possível enviar o link de redefinição. Tente novamente."
        : null,
      errors: {},
      isSubmitting: false,
      successMessage: result.error
        ? null
        : "Confira seu e-mail para acessar o link de redefinição.",
    }));
  }

  async function handleResendVerification() {
    const email = values.email.trim();

    if (!email || isResendingVerification) {
      return;
    }

    setIsResendingVerification(true);

    try {
      const response = await fetch("/api/auth/send-verification-email", {
        body: JSON.stringify({
          callbackURL: `${window.location.origin}/dashboard`,
          email,
        }),
        headers: {
          "content-type": "application/json",
        },
        method: "POST",
      });

      if (!response.ok) {
        setBannerMessage("Não foi possível reenviar o e-mail de verificação.");
        return;
      }

      setBannerMessage("E-mail de verificação enviado. Confira sua caixa de entrada.");
    } catch {
      setBannerMessage("Não foi possível reenviar o e-mail de verificação.");
    } finally {
      setIsResendingVerification(false);
    }
  }

  if (resetToken) {
    return <ResetPasswordCard resetToken={resetToken} />;
  }

  if (needsSecondStep) {
    return (
      <SecondStepCard
        onRestart={(message) => {
          setNeedsSecondStep(false);
          setValues((currentValues) => ({ ...currentValues, password: "" }));
          setBannerMessage(message);
        }}
        onSignedIn={() => router.replace("/dashboard")}
      />
    );
  }

  const formLocked = isSubmitting;
  const forgotPasswordLocked = forgotPassword.isSubmitting;

  return (
    <>
      <section className="panel w-full max-w-[460px] p-8 sm:p-10">
        <div className="space-y-7">
          <div className="space-y-2">
            <p className="section-eyebrow">Entrar</p>
            <h1 className="text-[clamp(1.875rem,4.5vw,2.375rem)] font-extrabold leading-[1.08] tracking-[-0.035em] text-(--fg)">
              Bem-vindo de volta
            </h1>
          </div>

          {bannerMessage ? (
            <p className="notice notice-danger" role="alert">
              {bannerMessage}
            </p>
          ) : null}

          {sso ? (
            <SsoButton
              onError={setBannerMessage}
              sso={sso}
              variant={showPasswordForm ? "secondary" : "primary"}
            />
          ) : null}

          {sso && showPasswordForm ? (
            <p className="text-center text-xs font-semibold uppercase tracking-[0.12em] text-(--secondary)">
              ou
            </p>
          ) : null}

          {showPasswordForm ? (
            <>
              <form className="space-y-5" noValidate onSubmit={handleSubmit}>
                <FieldShell
                  autoComplete="email"
                  disabled={formLocked}
                  error={errors.email}
                  label="E-mail"
                  name="login-email"
                  onChange={handleChange("email")}
                  placeholder="maria@empresa.com.br"
                  readOnly={formLocked}
                  type="email"
                  value={values.email}
                />
                <FieldShell
                  autoComplete="current-password"
                  disabled={formLocked}
                  error={errors.password}
                  label="Senha"
                  name="login-password"
                  onChange={handleChange("password")}
                  readOnly={formLocked}
                  type="password"
                  value={values.password}
                />
                <ShellButton
                  className="w-full"
                  disabled={formLocked}
                  loading={isSubmitting}
                  type="submit"
                >
                  {isSubmitting ? "Entrando..." : "Entrar"}
                </ShellButton>
                {showResendVerification ? (
                  <ShellButton
                    className="w-full"
                    disabled={formLocked}
                    loading={isResendingVerification}
                    onClick={handleResendVerification}
                    type="button"
                    variant="secondary"
                  >
                    {isResendingVerification
                      ? "Enviando..."
                      : "Reenviar e-mail de verificação"}
                  </ShellButton>
                ) : null}
              </form>
            </>
          ) : passwordSignIn === "fallback" ? (
            <button
              className="w-fit p-0 text-left text-sm font-bold text-(--accent-ink) underline-offset-4 hover:underline"
              onClick={() => setShowPasswordForm(true)}
              type="button"
            >
              Entrar com senha
            </button>
          ) : null}

          <div className="flex flex-col gap-3 border-t border-(--border) pt-5 text-sm text-(--secondary)">
            {showPasswordForm ? (
              <button
                className="w-fit p-0 text-left font-bold text-(--accent-ink) underline-offset-4 hover:underline"
                onClick={openForgotPasswordModal}
                type="button"
              >
                Esqueceu sua senha?
              </button>
            ) : null}
            {signupAvailable ? (
              <p>
                Ainda não tem uma conta?{" "}
                <Link
                  className="font-bold text-(--accent-ink) underline-offset-4 hover:underline"
                  href="/signup"
                >
                  Criar conta
                </Link>
              </p>
            ) : null}
          </div>
        </div>
      </section>

      <ForgotPasswordDialog
        bannerMessage={forgotPassword.bannerMessage}
        email={forgotPassword.values.email}
        emailError={forgotPassword.errors.email}
        isOpen={forgotPassword.isOpen}
        isSubmitting={forgotPasswordLocked}
        onClose={closeForgotPasswordModal}
        onEmailChange={handleForgotPasswordChange}
        onSubmit={handleForgotPasswordSubmit}
        successMessage={forgotPassword.successMessage}
      />
    </>
  );
}

type ForgotPasswordDialogProps = {
  bannerMessage: string | null;
  email: string;
  emailError?: string;
  isOpen: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onEmailChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  successMessage: string | null;
};

function ForgotPasswordDialog({
  bannerMessage,
  email,
  emailError,
  isOpen,
  isSubmitting,
  onClose,
  onEmailChange,
  onSubmit,
  successMessage,
}: ForgotPasswordDialogProps) {
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isSubmitting) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-[560px] sm:p-8" showCloseButton={false}>
        <div className="space-y-6">
          <DialogHeader className="space-y-3">
            <DialogTitle>Redefinir sua senha</DialogTitle>
            <DialogDescription className="max-w-[40ch]">
              Informe o endereço de e-mail associado à sua conta e enviaremos um
              link de redefinição.
            </DialogDescription>
          </DialogHeader>

          {bannerMessage ? (
            <p className="notice notice-danger" role="alert">
              {bannerMessage}
            </p>
          ) : null}

          {successMessage ? (
            <p className="notice notice-success" role="status">
              {successMessage}
            </p>
          ) : null}

          <form className="space-y-6" noValidate onSubmit={onSubmit}>
            <FieldShell
              autoComplete="email"
              disabled={isSubmitting}
              error={emailError}
              label="E-mail"
              name="forgot-password-email"
              onChange={onEmailChange}
              placeholder="maria@empresa.com.br"
              readOnly={isSubmitting}
              type="email"
              value={email}
            />

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <ShellButton
                disabled={isSubmitting}
                onClick={onClose}
                type="button"
                variant="secondary"
              >
                Cancelar
              </ShellButton>
              <ShellButton
                disabled={isSubmitting}
                loading={isSubmitting}
                type="submit"
              >
                {isSubmitting ? "Enviando..." : "Enviar link de redefinição"}
              </ShellButton>
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordCard({ resetToken }: { resetToken: string }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    const submittedPassword = String(
      formData.get("reset-password") ?? password,
    );
    const validationResult = resetPasswordSchema.safeParse({
      newPassword: submittedPassword,
    });

    if (!validationResult.success) {
      setError(
        newPasswordLengthError(submittedPassword) ?? PASSWORD_TOO_SHORT_MESSAGE,
      );
      setSuccessMessage(null);
      return;
    }

    setPassword(validationResult.data.newPassword);
    setError(null);
    setSuccessMessage(null);
    setIsSubmitting(true);

    const result = await authClient.resetPassword({
      newPassword: validationResult.data.newPassword,
      token: resetToken,
    });

    if (result.error) {
      const normalizedErrorMessage = normalizeAuthErrorMessage(result.error);

      setError(
        normalizedErrorMessage.includes("invalid token")
          ? "Este link de redefinição é inválido ou expirou."
          : (describePasswordRefusal(result.error) ??
              "Algo deu errado. Tente novamente."),
      );
      setIsSubmitting(false);
      return;
    }

    setSuccessMessage(
      "Sua senha foi redefinida. Entre com sua nova senha.",
    );
    setIsSubmitting(false);
  }

  const formLocked = isSubmitting;

  return (
    <section className="panel w-full max-w-[440px] p-8 sm:p-10">
      <div className="space-y-8">
        <div className="space-y-2">
          <p className="section-eyebrow">Redefinir senha</p>
          <h1 className="text-[clamp(1.875rem,4.5vw,2.375rem)] font-extrabold leading-[1.08] tracking-[-0.035em] text-(--fg)">
            Crie uma nova senha
          </h1>
        </div>

        {error ? (
          <p className="notice notice-danger" role="alert">
            {error}
          </p>
        ) : null}

        {successMessage ? (
          <p className="notice notice-success" role="status">
            {successMessage}
          </p>
        ) : null}

        <form className="space-y-5" noValidate onSubmit={handleSubmit}>
          <FieldShell
            autoComplete="new-password"
            disabled={formLocked}
            error={error ?? undefined}
            helper="Deve ter pelo menos 15 caracteres"
            label="Nova senha"
            name="reset-password"
            onChange={(event) => {
              setPassword(event.target.value);
              setError(null);
              setSuccessMessage(null);
            }}
            readOnly={formLocked}
            type="password"
            value={password}
          />
          <ShellButton
            className="w-full"
            disabled={formLocked}
            loading={isSubmitting}
            type="submit"
          >
            {isSubmitting ? "Atualizando senha..." : "Atualizar senha"}
          </ShellButton>
        </form>
      </div>
    </section>
  );
}

type SecondStepCardProps = {
  /** Back to the password, with a reason to show there. */
  onRestart: (message: string) => void;
  onSignedIn: () => void;
};

function SecondStepCard({ onRestart, onSignedIn }: SecondStepCardProps) {
  const [code, setCode] = useState("");
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    const trimmed = code.replace(/\s+/g, "");

    if (!useBackupCode && !/^\d{6}$/.test(trimmed)) {
      setError("Informe o código de 6 dígitos exibido no seu aplicativo autenticador.");
      return;
    }

    if (useBackupCode && trimmed.length === 0) {
      setError("Informe um dos seus códigos de backup.");
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const response = await fetch(
        useBackupCode
          ? "/api/auth/two-factor/verify-backup-code"
          : "/api/auth/two-factor/verify-totp",
        {
          body: JSON.stringify({ code: trimmed }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );

      if (response.ok) {
        onSignedIn();
        return;
      }

      const payload = (await response.json().catch(() => null)) as {
        code?: string;
        message?: string;
      } | null;

      switch (payload?.code) {
        case "INVALID_CODE":
          setError(
            "Esse código não está correto. Verifique o horário do seu celular e tente o código mais recente.",
          );
          break;
        case "INVALID_BACKUP_CODE":
          setError("Esse código de backup não está correto ou já foi usado.");
          break;
        case "ACCOUNT_TEMPORARILY_LOCKED":
          setError(
            "Muitos códigos incorretos. A verificação em duas etapas está bloqueada por 15 minutos.",
          );
          break;
        case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
          onRestart("Muitos códigos incorretos. Entre novamente para tentar de novo.");
          return;
        case "INVALID_TWO_FACTOR_COOKIE":
          onRestart("O tempo expirou. Entre novamente.");
          return;
        default:
          setError("Algo deu errado. Tente novamente.");
      }
    } catch {
      setError("Algo deu errado. Tente novamente.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="panel w-full max-w-[460px] p-8 sm:p-10">
      <div className="space-y-7">
        <div className="space-y-2">
          <p className="section-eyebrow">Verificação em duas etapas</p>
          <h1 className="text-[clamp(1.875rem,4.5vw,2.375rem)] font-extrabold leading-[1.08] tracking-[-0.035em] text-(--fg)">
            {useBackupCode ? "Informe um código de backup" : "Informe seu código"}
          </h1>
          <p className="text-sm leading-6 text-(--secondary)">
            {useBackupCode
              ? "Cada código de backup funciona apenas uma vez."
              : "Abra seu aplicativo autenticador e informe o código de 6 dígitos exibido."}
          </p>
        </div>

        {error ? (
          <p className="notice notice-danger" role="alert">
            {error}
          </p>
        ) : null}

        <form className="space-y-5" noValidate onSubmit={handleSubmit}>
          <FieldShell
            autoComplete="one-time-code"
            disabled={isSubmitting}
            label={useBackupCode ? "Código de backup" : "Código de 6 dígitos"}
            name="second-step-code"
            onChange={(event) => {
              setCode(event.target.value);
              setError(null);
            }}
            readOnly={isSubmitting}
            value={code}
          />
          <ShellButton
            className="w-full"
            disabled={isSubmitting}
            loading={isSubmitting}
            type="submit"
          >
            {isSubmitting ? "Verificando..." : "Continuar"}
          </ShellButton>
        </form>

        <div className="border-t border-(--border) pt-5 text-sm">
          <button
            className="w-fit p-0 text-left font-bold text-(--accent-ink) underline-offset-4 hover:underline"
            onClick={() => {
              setUseBackupCode((current) => !current);
              setCode("");
              setError(null);
            }}
            type="button"
          >
            {useBackupCode
              ? "Usar um código do aplicativo"
              : "Perdeu o celular? Use um código de backup"}
          </button>
        </div>
      </div>
    </section>
  );
}
