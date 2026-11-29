"use client";

import { ShieldCheckIcon } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Brand } from "@/components/layout/brand";
import { PublicLegalFooter } from "@/components/layout/public-legal-links";
import { FieldShell, ShellButton } from "@/components/shared/form-shell";
import type { SigningVerificationState } from "@/lib/schemas/signing";

type Method = SigningVerificationState["required"][number];

const METHOD_COPY: Record<Method, { helper: string; label: string }> = {
  access_code: {
    helper:
      "O remetente forneceu este código separadamente, por exemplo por telefone.",
    label: "Código de acesso",
  },
  account: {
    helper:
      "Este documento é assinado com sua própria conta aqui. Digite a senha que você usa para entrar.",
    label: "Senha",
  },
  email_code: {
    helper:
      "Enviamos um código de 6 dígitos por e-mail para o endereço para o qual este documento foi enviado.",
    label: "Código do seu e-mail",
  },
  whatsapp_otp: {
    helper:
      "Enviaremos um código numérico de 6 dígitos para o seu WhatsApp cadastrado. O código expira em 10 minutos.",
    label: "Código do seu WhatsApp",
  },
};

function formatWhatsappTarget(maskedPhone?: string | null): string {
  if (!maskedPhone) {
    return "o WhatsApp cadastrado";
  }

  const lastFour = maskedPhone.replace(/\D/g, "").slice(-4);
  return lastFour.length === 4
    ? `o WhatsApp final ${lastFour}`
    : `o WhatsApp ${maskedPhone}`;
}

export function SignerVerificationScreen({
  state,
  token,
}: {
  state: SigningVerificationState;
  token: string;
}) {
  const method = state.pending[0]!;
  const hasPhone = Boolean(state.hasPhone || state.maskedPhone);
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    state.emailCodeSentAt && method === "email_code"
      ? `Um código foi enviado para ${state.maskedEmail}.`
      : state.whatsappOtpSentAt && method === "whatsapp_otp"
        ? `Código enviado para ${formatWhatsappTarget(state.maskedPhone)}.`
        : null,
  );
  const [isChecking, setIsChecking] = useState(false);
  const [sendingChannel, setSendingChannel] = useState<
    "email" | "whatsapp" | null
  >(null);
  // When the server will send another code, after it says the last one is
  // still in its resend cooldown, and the whole seconds left until then.
  // The seconds come from the clock, not from counting ticks, because a
  // hidden tab (the signer checking their email) can pause its timers.
  const [resendAt, setResendAt] = useState<number | null>(null);
  const [resendWait, setResendWait] = useState(0);
  const autoSentWhatsappRef = useRef(false);
  const base = `/api/signing/${encodeURIComponent(token)}`;

  useEffect(() => {
    if (
      method !== "whatsapp_otp" ||
      state.whatsappOtpSentAt ||
      autoSentWhatsappRef.current
    ) {
      return;
    }

    autoSentWhatsappRef.current = true;
    void sendCode("whatsapp");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method, state.whatsappOtpSentAt]);

  async function sendCode(channel: "email" | "whatsapp") {
    setSendingChannel(channel);
    setError(null);

    try {
      const endpoint =
        method === "whatsapp_otp"
          ? `${base}/verify/whatsapp-otp`
          : `${base}/verify/email-code`;
      const response = await fetch(endpoint, {
        ...(method === "email_code"
          ? {
              body: JSON.stringify({ channel }),
              headers: { "content-type": "application/json" },
            }
          : {}),
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        maskedEmail?: string;
        maskedPhone?: string | null;
        retryAfterSeconds?: number;
        sent?: boolean;
      } | null;

      if (!response.ok) {
        setError(payload?.error ?? "Não foi possível enviar o código agora.");
        return;
      }

      const destination =
        channel === "whatsapp"
          ? formatWhatsappTarget(payload?.maskedPhone ?? state.maskedPhone)
          : (payload?.maskedEmail ?? state.maskedEmail);

      if (payload?.sent === false) {
        setNotice(
          `Um código já foi enviado para ${destination} há menos de um minuto. Use esse código ou reenvie quando a contagem regressiva terminar.`,
        );
        const seconds = Math.max(1, Math.ceil(payload.retryAfterSeconds ?? 60));

        setResendAt(Date.now() + seconds * 1000);
        setResendWait(seconds);
        return;
      }

      setResendAt(Date.now() + 60 * 1000);
      setResendWait(60);

      setNotice(
        channel === "whatsapp"
          ? `Código enviado para ${destination}. Válido por 10 minutos.`
          : notice
            ? `Um novo código foi enviado para ${destination}. Válido por 10 minutos.`
            : `Um código foi enviado para ${destination}. Válido por 10 minutos.`,
      );
    } catch {
      setError("Não foi possível enviar o código agora.");
    } finally {
      setSendingChannel(null);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsChecking(true);
    setError(null);

    try {
      const response = await fetch(`${base}/verify`, {
        body: JSON.stringify(
          method === "account"
            ? { email, method, password: code }
            : { code, method },
        ),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setError(
          payload?.error ?? "Não foi possível verificar o código agora.",
        );
        return;
      }

      // The page reads the new cookie and shows the next check or the
      // document.
      window.location.reload();
    } catch {
      setError("Não foi possível verificar o código agora.");
    } finally {
      setIsChecking(false);
    }
  }

  useEffect(() => {
    if (resendAt === null) {
      return;
    }

    const until = resendAt;

    function tick() {
      const seconds = Math.ceil((until - Date.now()) / 1000);

      if (seconds > 0) {
        setResendWait(seconds);
        return;
      }

      setResendAt(null);
      setResendWait(0);
      setNotice(
        `Um código foi enviado para ${state.maskedEmail}. Se não tiver chegado, você já pode enviar um novo.`,
      );
    }

    const timer = window.setInterval(tick, 1000);

    document.addEventListener("visibilitychange", tick);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [resendAt, state.maskedEmail]);

  const copy = METHOD_COPY[method];
  const step = state.required.indexOf(method) + 1;

  return (
    <div className="flex min-h-screen flex-col">
      <header>
        <div className="page-width flex items-center py-4">
          <Brand href="/" />
        </div>
      </header>
      <main className="page-width flex flex-1 items-center justify-center py-10">
        <section
          className="panel w-full max-w-[560px] px-6 py-10 sm:px-10 sm:py-12"
          data-animate="enter"
        >
          <span
            aria-hidden="true"
            className="inline-flex size-14 items-center justify-center rounded-2xl bg-(--accent-soft) text-(--accent)"
          >
            <ShieldCheckIcon className="size-6" strokeWidth={2.2} />
          </span>
          <h1 className="mt-6 text-[clamp(1.625rem,4vw,2rem)] font-extrabold leading-tight tracking-[-0.03em] text-(--fg)">
            Confirme que é você
          </h1>
          <p className="mt-3 text-base leading-7 text-(--secondary)">
            {state.senderName} solicitou uma verificação antes de você abrir
            &ldquo;{state.envelopeTitle}&rdquo;.
            {state.required.length > 1
              ? ` Etapa ${String(step)} de ${String(state.required.length)}.`
              : ""}
          </p>
          <form className="mt-8 grid gap-5" onSubmit={handleSubmit}>
            {method === "account" ? (
              <FieldShell
                autoComplete="username"
                helper={`O endereço para o qual este documento foi enviado (${state.maskedEmail}).`}
                label="Endereço de e-mail"
                name="signer-email"
                onChange={(event) => setEmail(event.target.value)}
                readOnly={false}
                type="email"
                value={email}
              />
            ) : null}
            <FieldShell
              autoComplete={
                method === "account" ? "current-password" : "one-time-code"
              }
              helper={copy.helper}
              label={copy.label}
              name="signer-code"
              onChange={(event) => setCode(event.target.value)}
              readOnly={false}
              type={method === "account" ? "password" : "text"}
              value={code}
            />
            {notice ? (
              <p className="notice notice-accent" role="status">
                {notice}
              </p>
            ) : null}
            {error ? (
              <p className="notice notice-danger" role="alert">
                {error}
              </p>
            ) : null}
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <ShellButton
                  disabled={
                    (method === "account"
                      ? code.length === 0
                      : code.trim().length === 0) ||
                    (method === "account" && email.trim().length === 0)
                  }
                  loading={isChecking}
                  type="submit"
                >
                  Continuar
                </ShellButton>

                {method === "whatsapp_otp" ? (
                  <ShellButton
                    disabled={resendWait > 0 || sendingChannel !== null}
                    loading={sendingChannel === "whatsapp"}
                    onClick={() => void sendCode("whatsapp")}
                    variant={code.trim().length === 0 ? "primary" : "secondary"}
                  >
                    {!notice
                      ? sendingChannel === "whatsapp"
                        ? "Enviando código para seu WhatsApp..."
                        : "Enviar código por WhatsApp"
                      : resendWait > 0
                        ? `Reenviar código em ${String(resendWait)}s`
                        : "Reenviar código por WhatsApp"}
                  </ShellButton>
                ) : null}

                {method === "email_code" && hasPhone ? (
                  <ShellButton
                    disabled={resendWait > 0 || sendingChannel !== null}
                    loading={sendingChannel === "whatsapp"}
                    onClick={() => void sendCode("whatsapp")}
                    variant={state.requireWhatsappOtp ? "primary" : "secondary"}
                  >
                    {resendWait > 0
                      ? `WhatsApp (${String(resendWait)}s)`
                      : "Enviar código por WhatsApp"}
                  </ShellButton>
                ) : null}

                {method === "email_code" ? (
                  <ShellButton
                    disabled={resendWait > 0 || sendingChannel !== null}
                    loading={sendingChannel === "email"}
                    onClick={() => void sendCode("email")}
                    variant="secondary"
                  >
                    {!notice
                      ? "Enviar código por e-mail"
                      : resendWait > 0
                        ? `Reenviar por e-mail em ${String(resendWait)}s`
                        : "Enviar código por e-mail"}
                  </ShellButton>
                ) : null}
              </div>
            </div>
          </form>
        </section>
      </main>
      <PublicLegalFooter />
    </div>
  );
}
