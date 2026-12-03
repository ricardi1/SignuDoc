"use client";

import {
  AlertCircleIcon,
  CheckCircle2Icon,
  Loader2Icon,
  LogOutIcon,
  ShieldCheckIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { FieldShell } from "@/components/shared/form-shell";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";
import {
  DEFAULT_BRAND_COLOR,
  getContrastingTextColor,
  normalizeBrandColor,
} from "@/lib/brand-color";
import type { PublicInvitationView } from "@/lib/workspace-invitations";

type InviteAcceptClientProps = {
  currentUser: { email: string; name: string } | null;
  token: string;
  view: PublicInvitationView;
};

export function InviteAcceptClient({
  currentUser,
  token,
  view,
}: InviteAcceptClientProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const brandHex =
    normalizeBrandColor(view.branding.brandColor) ?? DEFAULT_BRAND_COLOR;
  const brandTextColor = getContrastingTextColor(brandHex);

  const invitation = view.invitation;
  const isSameEmail =
    Boolean(currentUser && invitation) &&
    currentUser!.email.trim().toLowerCase() ===
      invitation!.email.trim().toLowerCase();

  async function acceptLoggedIn() {
    setIsSubmitting(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/invitations/${encodeURIComponent(token)}/accept`,
        { method: "POST" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        redirectUrl?: string;
      } | null;

      if (!response.ok) {
        setError(payload?.error ?? "Não foi possível aceitar o convite.");
        return;
      }

      window.location.assign(payload?.redirectUrl ?? "/dashboard");
    } catch {
      setError("Erro de comunicação ao aceitar o convite.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSignOutAndSwitch() {
    setIsSubmitting(true);
    setError(null);
    try {
      await authClient.signOut();
      router.refresh();
      window.location.reload();
    } catch {
      setError("Não foi possível encerrar a sessão atual.");
      setIsSubmitting(false);
    }
  }

  async function handleLoginAndAccept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invitation || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const signIn = await authClient.signIn.email({
        email: invitation.email,
        password,
      });

      if (signIn.error) {
        setError(
          signIn.error.message ||
            "E-mail ou senha inválidos. Verifique e tente novamente.",
        );
        return;
      }

      const response = await fetch(
        `/api/invitations/${encodeURIComponent(token)}/accept`,
        { method: "POST" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        redirectUrl?: string;
      } | null;

      if (!response.ok) {
        setError(payload?.error ?? "Não foi possível aceitar o convite.");
        return;
      }

      window.location.assign(payload?.redirectUrl ?? "/dashboard");
    } catch {
      setError("Erro de comunicação ao autenticar.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRegisterAndAccept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!invitation || isSubmitting) {
      return;
    }

    if (name.trim().length < 2) {
      setError("Informe seu nome completo.");
      return;
    }
    if (password.length < 8) {
      setError("A senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (password !== confirmPassword) {
      setError("As senhas informadas não conferem.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const response = await fetch(
        `/api/invitations/${encodeURIComponent(token)}/accept`,
        {
          body: JSON.stringify({
            name: name.trim(),
            password,
          }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        redirectUrl?: string;
      } | null;

      if (!response.ok) {
        setError(payload?.error ?? "Não foi possível criar sua conta.");
        return;
      }

      window.location.assign(payload?.redirectUrl ?? "/dashboard");
    } catch {
      setError("Erro de comunicação ao concluir o cadastro.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const unavailableMessage =
    view.status === "expired"
      ? "Este link de convite expirou. Peça ao administrador da empresa para reenviar o convite."
      : view.status === "revoked"
        ? "Este convite foi revogado pelo administrador e não pode mais ser utilizado."
        : view.status === "accepted"
          ? "Este convite já foi aceito anteriormente. Você pode entrar diretamente na sua conta."
          : "O link de convite informado é inválido ou não existe.";

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-(--bg) px-4 py-10">
      <div className="panel w-full max-w-md space-y-6 p-6 sm:p-8">
        {/* Branding do workspace */}
        <div className="flex flex-col items-center gap-3 text-center">
          {view.branding.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              alt={view.branding.organizationName}
              className="max-h-11 max-w-[180px] object-contain"
              src={view.branding.logoUrl}
            />
          ) : (
            <span
              className="inline-flex size-11 items-center justify-center rounded-2xl text-lg font-extrabold"
              style={{ backgroundColor: brandHex, color: brandTextColor }}
            >
              {view.branding.organizationName.slice(0, 1).toUpperCase()}
            </span>
          )}
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-(--tertiary)">
              {view.branding.organizationName}
            </p>
            <h1 className="mt-1 text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
              {view.status === "pending"
                ? "Convite de acesso"
                : "Convite indisponível"}
            </h1>
          </div>
        </div>

        {view.status !== "pending" || !invitation ? (
          <div className="space-y-4 text-center">
            <div className="mx-auto inline-flex size-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
              <AlertCircleIcon className="h-6 w-6" />
            </div>
            <p className="text-sm leading-6 text-(--secondary)">
              {unavailableMessage}
            </p>
            {view.branding.supportAddress ? (
              <p className="text-xs text-(--tertiary)">
                Precisa de ajuda? Contate{" "}
                <a
                  className="font-semibold text-(--fg) underline"
                  href={`mailto:${view.branding.supportAddress}`}
                >
                  {view.branding.supportAddress}
                </a>
                .
              </p>
            ) : null}
            <div className="pt-2">
              <Button asChild className="w-full" variant="outline">
                <Link href="/login">Ir para o login</Link>
              </Button>
            </div>
          </div>
        ) : (
          <>
            {/* Resumo do convite */}
            <div className="space-y-1.5 rounded-2xl border border-(--border) bg-(--surface-subtle) p-4 text-xs">
              <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-(--tertiary)">
                <ShieldCheckIcon className="h-3.5 w-3.5 text-(--accent)" />
                Detalhes do convite
              </div>
              <p className="text-sm font-semibold text-(--fg)">
                {invitation.invitedByName
                  ? `${invitation.invitedByName} convidou você para `
                  : "Você foi convidado(a) para "}
                <strong>{invitation.workspaceName}</strong>
              </p>
              <p className="text-(--secondary)">
                Perfil atribuído:{" "}
                <strong className="text-(--fg)">{invitation.roleName}</strong>
              </p>
              {invitation.roleDescription ? (
                <p className="text-(--tertiary)">
                  {invitation.roleDescription}
                </p>
              ) : null}
            </div>

            {error ? (
              <p className="notice notice-danger text-sm" role="alert">
                {error}
              </p>
            ) : null}

            {/* Estado 1: Já logado com o mesmo e-mail */}
            {currentUser && isSameEmail ? (
              <div className="space-y-4">
                <p className="text-sm text-(--secondary)">
                  Você está autenticado como{" "}
                  <strong className="text-(--fg)">{currentUser.email}</strong>.
                  Clique abaixo para aceitar e entrar na empresa.
                </p>
                <Button
                  className="w-full gap-2"
                  disabled={isSubmitting}
                  onClick={() => void acceptLoggedIn()}
                  style={{ backgroundColor: brandHex, color: brandTextColor }}
                  type="button"
                >
                  {isSubmitting ? (
                    <Loader2Icon className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2Icon className="h-4 w-4" />
                  )}
                  {isSubmitting ? "Aceitando..." : "Aceitar convite e entrar"}
                </Button>
              </div>
            ) : currentUser && !isSameEmail ? (
              /* Estado 2: Logado com outro e-mail */
              <div className="space-y-4">
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-5 text-amber-900">
                  Você está logado como <strong>{currentUser.email}</strong>,
                  mas este convite foi destinado para{" "}
                  <strong>{invitation.email}</strong>.
                </div>
                <Button
                  className="w-full gap-2"
                  disabled={isSubmitting}
                  onClick={() => void handleSignOutAndSwitch()}
                  type="button"
                  variant="outline"
                >
                  {isSubmitting ? (
                    <Loader2Icon className="h-4 w-4 animate-spin" />
                  ) : (
                    <LogOutIcon className="h-4 w-4" />
                  )}
                  Sair e entrar com a conta convidada
                </Button>
              </div>
            ) : view.existingAccount ? (
              /* Estado 3: Não autenticado, mas já possui conta */
              <form
                className="space-y-4"
                onSubmit={(e) => void handleLoginAndAccept(e)}
              >
                <p className="text-xs leading-5 text-(--secondary)">
                  Encontramos uma conta com o e-mail{" "}
                  <strong className="text-(--fg)">{invitation.email}</strong>.
                  Informe sua senha para entrar e aceitar o convite.
                </p>
                <FieldShell
                  disabled
                  label="E-mail"
                  name="invite-login-email"
                  readOnly
                  type="email"
                  value={invitation.email}
                />
                <FieldShell
                  autoComplete="current-password"
                  disabled={isSubmitting}
                  label="Senha"
                  name="invite-login-password"
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Digite sua senha"
                  readOnly={false}
                  type="password"
                  value={password}
                />
                <Button
                  className="w-full gap-2"
                  disabled={isSubmitting || !password}
                  style={{ backgroundColor: brandHex, color: brandTextColor }}
                  type="submit"
                >
                  {isSubmitting ? (
                    <Loader2Icon className="h-4 w-4 animate-spin" />
                  ) : null}
                  {isSubmitting ? "Entrando..." : "Entrar e aceitar convite"}
                </Button>
              </form>
            ) : (
              /* Estado 4: Novo usuário */
              <form
                className="space-y-4"
                onSubmit={(e) => void handleRegisterAndAccept(e)}
              >
                <p className="text-xs leading-5 text-(--secondary)">
                  Crie sua conta para aceitar o convite e acessar{" "}
                  <strong className="text-(--fg)">
                    {invitation.workspaceName}
                  </strong>
                  .
                </p>
                <FieldShell
                  disabled
                  label="E-mail convidado"
                  name="invite-email"
                  readOnly
                  type="email"
                  value={invitation.email}
                />
                <FieldShell
                  autoComplete="name"
                  disabled={isSubmitting}
                  label="Nome completo"
                  maxLength={120}
                  name="invite-name"
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Seu nome completo"
                  readOnly={false}
                  type="text"
                  value={name}
                />
                <FieldShell
                  autoComplete="new-password"
                  disabled={isSubmitting}
                  label="Senha"
                  maxLength={128}
                  name="invite-password"
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo de 8 caracteres"
                  readOnly={false}
                  type="password"
                  value={password}
                />
                <FieldShell
                  autoComplete="new-password"
                  disabled={isSubmitting}
                  label="Confirmar senha"
                  maxLength={128}
                  name="invite-confirm-password"
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repita sua senha"
                  readOnly={false}
                  type="password"
                  value={confirmPassword}
                />
                <Button
                  className="w-full gap-2"
                  disabled={
                    isSubmitting ||
                    !name.trim() ||
                    password.length < 8 ||
                    password !== confirmPassword
                  }
                  style={{ backgroundColor: brandHex, color: brandTextColor }}
                  type="submit"
                >
                  {isSubmitting ? (
                    <Loader2Icon className="h-4 w-4 animate-spin" />
                  ) : null}
                  {isSubmitting
                    ? "Criando conta..."
                    : "Criar conta e aceitar convite"}
                </Button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
