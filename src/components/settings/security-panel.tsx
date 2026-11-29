"use client";

import { useEffect, useState } from "react";

import type { SystemAuditEvent } from "@/lib/services/system-audit";
import {
  SESSION_IDLE_CHOICES,
  SESSION_MAX_HOURS_CHOICES,
} from "@/lib/session-choices";

// Sign-in security and the install's own audit trail. Administrators only.

const GENERIC_ERROR_MESSAGE = "Algo deu errado. Tente novamente.";

type AuditResponse = {
  chain?:
    | { events: number; ok: true }
    | { brokenAtSequence: number; events: number; ok: false };
  error?: string;
  events?: SystemAuditEvent[];
} | null;

const EVENT_LABELS: Record<SystemAuditEvent["event"], string> = {
  account_closure_requested: "Encerramento de conta solicitado",
  account_deleted: "Conta excluída",
  api_key_created: "Chave de API criada",
  api_key_revoked: "Chave de API revogada",
  email_domain_changed: "Domínio de e-mail alterado",
  embed_origin_added: "Site permitido para incorporar assinatura",
  embed_origin_removed: "Site removido da permissão de incorporar assinatura",
  envelope_deleted: "Envelope concluído excluído",
  envelope_deletion_cancelled: "Exclusão de envelope cancelada",
  envelope_deletion_scheduled: "Exclusão de envelope agendada",
  envelope_file_downloaded: "Arquivo de outro membro baixado",
  identity_verification_revoked: "Confirmação de identidade revogada",
  identity_verified: "Identidade confirmada",
  logo_changed: "Logotipo alterado",
  part11_mode_changed: "Modo 21 CFR Part 11 alterado",
  password_changed: "Senha alterada",
  password_reset: "Senha redefinida por link de e-mail",
  reauthentication_failed: "Senha incorreta ao assinar",
  role_changed: "Função alterada",
  settings_changed: "Configurações alteradas",
  sign_in_failed: "Falha no login",
  sign_in_locked: "Login bloqueado após senhas incorretas",
  sign_in_succeeded: "Login realizado",
  sessions_revoked: "Sessões encerradas em todos os dispositivos",
  signed_out: "Logout realizado",
  signing_locked: "Assinatura bloqueada",
  signing_unlocked: "Assinatura desbloqueada",
  team_created: "Equipe criada",
  team_deleted: "Equipe excluída",
  team_member_added: "Adicionado a uma equipe",
  team_member_removed: "Removido de uma equipe",
  team_updated: "Equipe alterada",
  two_factor_backup_codes_regenerated: "Novos códigos de recuperação gerados",
  two_factor_disabled: "Verificação em duas etapas desativada",
  two_factor_enabled: "Verificação em duas etapas ativada",
  two_factor_requirement_changed:
    "Obrigatoriedade da verificação em duas etapas alterada",
  two_factor_reset: "Verificação em duas etapas redefinida por um administrador",
  webhook_endpoint_changed: "Endpoint de webhook alterado",
  webhook_endpoint_created: "Endpoint de webhook adicionado",
  webhook_endpoint_deleted: "Endpoint de webhook removido",
};

const SIGN_IN_FAILURE_REASONS: Record<string, string> = {
  ACCOUNT_TEMPORARILY_LOCKED:
    "segunda etapa bloqueada após códigos incorretos",
  EMAIL_NOT_VERIFIED: "endereço de e-mail ainda não confirmado",
  INVALID_BACKUP_CODE: "código de recuperação incorreto",
  INVALID_CODE: "código do autenticador incorreto",
  INVALID_EMAIL_OR_PASSWORD: "e-mail ou senha incorretos",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE:
    "muitos códigos incorretos, sessão encerrada",
};

function describeEvent(event: SystemAuditEvent): string {
  const metadata = event.metadata ?? {};
  const target =
    typeof metadata.targetName === "string"
      ? `${metadata.targetName}${typeof metadata.targetEmail === "string" ? ` <${metadata.targetEmail}>` : ""}`
      : null;

  switch (event.event) {
    case "part11_mode_changed":
    case "two_factor_requirement_changed":
      return metadata.to === true ? "Ativado" : "Desativado";
    case "role_changed":
      return `${target ?? "Conta"}: ${String(metadata.from)} para ${String(metadata.to)}`;
    case "settings_changed":
      return typeof metadata.changes === "object" && metadata.changes
        ? Object.keys(metadata.changes).join(", ")
        : "";
    case "identity_verified":
      return `${target ?? ""}${typeof metadata.note === "string" ? `: ${metadata.note}` : ""}`;
    case "reauthentication_failed":
    case "signing_locked":
      return typeof metadata.failedAttempts === "number"
        ? `${String(metadata.failedAttempts)} incorretas seguidas`
        : "";
    case "sign_in_failed":
      return typeof metadata.reason === "string"
        ? (SIGN_IN_FAILURE_REASONS[metadata.reason] ?? metadata.reason)
        : "";
    case "sign_in_succeeded":
      return metadata.secondStep === "backup_code"
        ? "com código de recuperação"
        : metadata.secondStep === "authenticator"
          ? "com código do autenticador"
          : "";
    case "logo_changed":
      return metadata.action === "removed" ? "Removido" : "Substituído";
    case "email_domain_changed":
      return typeof metadata.domain === "string" ? metadata.domain : "";
    case "api_key_created":
    case "api_key_revoked":
      return [
        typeof metadata.name === "string" ? metadata.name : null,
        typeof metadata.prefix === "string" ? `${metadata.prefix}…` : null,
        metadata.reason === "role_removed"
          ? "o proprietário não é mais administrador"
          : null,
      ]
        .filter(Boolean)
        .join(", ");
    case "embed_origin_added":
    case "embed_origin_removed":
      return typeof metadata.origin === "string" ? metadata.origin : "";
    case "webhook_endpoint_created":
    case "webhook_endpoint_changed":
    case "webhook_endpoint_deleted":
      return [
        typeof metadata.url === "string" ? metadata.url : null,
        Array.isArray(metadata.events)
          ? `eventos: ${metadata.events.filter((type) => typeof type === "string").join(", ")}`
          : null,
        metadata.secretRotated === true ? "novo segredo de assinatura" : null,
        metadata.enabled === false
          ? "desativado"
          : metadata.enabled === true
            ? "ativado"
            : null,
      ]
        .filter(Boolean)
        .join(", ");
    case "team_created":
    case "team_deleted":
    case "team_updated":
      return typeof metadata.teamName === "string" ? metadata.teamName : "";
    case "team_member_added":
    case "team_member_removed":
      return [
        typeof metadata.teamName === "string" ? metadata.teamName : null,
        target,
      ]
        .filter(Boolean)
        .join(": ");
    case "envelope_deleted":
      return [
        typeof metadata.title === "string" ? `"${metadata.title}"` : null,
        typeof metadata.status === "string" ? metadata.status : null,
        typeof metadata.reason === "string" ? metadata.reason : null,
        typeof metadata.ownerEmail === "string"
          ? `enviado por ${metadata.ownerEmail}`
          : null,
      ]
        .filter(Boolean)
        .join(", ");
    case "envelope_deletion_scheduled":
    case "envelope_deletion_cancelled":
      return [
        typeof metadata.title === "string" ? `"${metadata.title}"` : null,
        typeof metadata.deleteAfter === "number"
          ? `${event.event === "envelope_deletion_scheduled" ? "para ser excluído" : "estava previsto"} em ${new Date(metadata.deleteAfter * 1000).toISOString().slice(0, 10)}`
          : null,
        typeof metadata.reason === "string" ? metadata.reason : null,
        typeof metadata.ownerEmail === "string"
          ? `enviado por ${metadata.ownerEmail}`
          : null,
      ]
        .filter(Boolean)
        .join(", ");
    case "envelope_file_downloaded":
      return [
        typeof metadata.file === "string"
          ? (downloadedFileLabels[metadata.file] ?? metadata.file)
          : null,
        typeof metadata.ownerEmail === "string"
          ? `enviado por ${metadata.ownerEmail}`
          : null,
      ]
        .filter(Boolean)
        .join(", ");
    default:
      return target ?? "";
  }
}

const downloadedFileLabels: Record<string, string> = {
  audit_trail: "trilha de auditoria",
  evidence: "certificado",
  original: "documento enviado",
  signed: "PDF assinado",
};

function describeMinutes(minutes: number): string {
  return minutes < 60
    ? `${String(minutes)} minutos`
    : minutes === 60
      ? "1 hora"
      : `${String(minutes / 60)} horas`;
}

function describeHours(hours: number): string {
  return hours % 24 === 0
    ? hours === 24
      ? "1 dia"
      : `${String(hours / 24)} dias`
    : `${String(hours)} horas`;
}

export function SecurityPanel({
  initialRequireTwoFactor,
  initialSessionIdleMinutes,
  initialSessionMaxHours,
}: {
  initialRequireTwoFactor: boolean;
  initialSessionIdleMinutes: number | null;
  initialSessionMaxHours: number | null;
}) {
  const [requireTwoFactor, setRequireTwoFactor] = useState(
    initialRequireTwoFactor,
  );
  const [savedLimits, setSavedLimits] = useState({
    sessionIdleMinutes: initialSessionIdleMinutes,
    sessionMaxHours: initialSessionMaxHours,
  });
  const [limits, setLimits] = useState(savedLimits);
  const [limitsMessage, setLimitsMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [audit, setAudit] = useState<AuditResponse>(null);
  const [auditRevision, setAuditRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    fetch("/api/admin/audit", { signal: controller.signal })
      .then(async (response) => {
        const payload = (await response
          .json()
          .catch(() => null)) as AuditResponse;

        setAudit(
          response.ok
            ? payload
            : { error: payload?.error ?? GENERIC_ERROR_MESSAGE },
        );
      })
      .catch((loadError: unknown) => {
        if (!(
          loadError instanceof DOMException && loadError.name === "AbortError"
        )) {
          setAudit({ error: GENERIC_ERROR_MESSAGE });
        }
      });

    return () => controller.abort();
  }, [auditRevision]);

  async function changeRequirement(next: boolean) {
    setIsSaving(true);
    setError(null);

    try {
      const response = await fetch("/api/admin/security", {
        body: JSON.stringify({ requireTwoFactor: next }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        requireTwoFactor?: boolean;
      } | null;

      if (!response.ok || typeof payload?.requireTwoFactor !== "boolean") {
        setError(payload?.error ?? GENERIC_ERROR_MESSAGE);
        return;
      }

      setRequireTwoFactor(payload.requireTwoFactor);
      setAuditRevision((value) => value + 1);
    } catch {
      setError(GENERIC_ERROR_MESSAGE);
    } finally {
      setIsSaving(false);
    }
  }

  async function saveLimits() {
    setIsSaving(true);
    setError(null);
    setLimitsMessage(null);

    try {
      const response = await fetch("/api/admin/security", {
        body: JSON.stringify(limits),
        headers: { "content-type": "application/json" },
        method: "PUT",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        sessionIdleMinutes?: number | null;
        sessionMaxHours?: number | null;
      } | null;

      if (!response.ok || payload?.sessionIdleMinutes === undefined) {
        setError(payload?.error ?? GENERIC_ERROR_MESSAGE);
        return;
      }

      const saved = {
        sessionIdleMinutes: payload.sessionIdleMinutes,
        sessionMaxHours: payload.sessionMaxHours ?? null,
      };

      setSavedLimits(saved);
      setLimits(saved);
      setLimitsMessage("Limites de sessão salvos.");
      setAuditRevision((value) => value + 1);
    } catch {
      setError(GENERIC_ERROR_MESSAGE);
    } finally {
      setIsSaving(false);
    }
  }

  const limitsChanged =
    limits.sessionIdleMinutes !== savedLimits.sessionIdleMinutes ||
    limits.sessionMaxHours !== savedLimits.sessionMaxHours;

  return (
    <div className="space-y-5 border-t border-(--border) pt-8" id="security">
      <div className="space-y-2">
        <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
          Segurança de login
        </h3>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          A verificação em duas etapas solicita um código de um aplicativo
          autenticador (como 1Password, Google Authenticator ou Microsoft
          Authenticator) após a senha. Quando você a torna obrigatória, qualquer
          pessoa com senha que ainda não a configurou será orientada a fazê-lo
          na próxima vez que abrir o aplicativo e não poderá realizar nenhuma
          outra ação até concluir. Contas que usam apenas login único (SSO) são
          gerenciadas pelo provedor de identidade. De qualquer forma, dez senhas
          incorretas para o mesmo endereço de e-mail bloqueiam o login por 15
          minutos.
        </p>
      </div>

      {error ? (
        <div className="notice notice-danger" role="alert">
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <span
          className={`pill ${requireTwoFactor ? "pill-success" : "pill-neutral"}`}
        >
          {requireTwoFactor ? "Obrigatória para todos" : "Opcional"}
        </span>
        <button
          className={
            requireTwoFactor ? "btn-quiet btn-quiet-danger" : "btn-quiet"
          }
          disabled={isSaving}
          onClick={() => void changeRequirement(!requireTwoFactor)}
          type="button"
        >
          {isSaving
            ? "Salvando..."
            : requireTwoFactor
              ? "Deixar de exigir verificação em duas etapas"
              : "Exigir verificação em duas etapas"}
        </button>
      </div>

      <div className="space-y-3">
        <h4 className="text-[0.9375rem] font-bold text-(--fg)">Sessões</h4>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          Por quanto tempo alguém permanece conectado. Uma alteração se aplica a
          todos os usuários conectados atualmente, a partir do próximo clique.
          Qualquer pessoa também pode sair de todos os dispositivos nas próprias
          Configurações.
        </p>
        <div className="grid max-w-xl gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5">
            <span className="text-[0.8125rem] font-semibold text-(--secondary)">
              Encerrar sessão após inatividade de
            </span>
            <select
              className="field-input"
              disabled={isSaving}
              onChange={(event) => {
                setLimitsMessage(null);
                setLimits((current) => ({
                  ...current,
                  sessionIdleMinutes:
                    event.target.value === ""
                      ? null
                      : Number(event.target.value),
                }));
              }}
              value={limits.sessionIdleMinutes ?? ""}
            >
              <option value="">Nunca</option>
              {SESSION_IDLE_CHOICES.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {describeMinutes(minutes)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5">
            <span className="text-[0.8125rem] font-semibold text-(--secondary)">
              Encerrar sessão no máximo após
            </span>
            <select
              className="field-input"
              disabled={isSaving}
              onChange={(event) => {
                setLimitsMessage(null);
                setLimits((current) => ({
                  ...current,
                  sessionMaxHours:
                    event.target.value === ""
                      ? null
                      : Number(event.target.value),
                }));
              }}
              value={limits.sessionMaxHours ?? ""}
            >
              <option value="">7 dias (padrão)</option>
              {SESSION_MAX_HOURS_CHOICES.filter((hours) => hours !== 168).map(
                (hours) => (
                  <option key={hours} value={hours}>
                    {describeHours(hours)}
                  </option>
                ),
              )}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            className="btn-quiet"
            disabled={isSaving || !limitsChanged}
            onClick={() => void saveLimits()}
            type="button"
          >
            {isSaving ? "Salvando..." : "Salvar limites de sessão"}
          </button>
          {limitsMessage ? (
            <span className="text-sm text-(--secondary)" role="status">
              {limitsMessage}
            </span>
          ) : null}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="text-[0.9375rem] font-bold text-(--fg)">
            Trilha de auditoria do site
          </h4>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-quiet"
              onClick={() => setAuditRevision((value) => value + 1)}
              type="button"
            >
              Atualizar
            </button>
            <a className="btn-quiet" href="/api/admin/audit?format=csv">
              Baixar como CSV
            </a>
          </div>
        </div>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          Logins e falhas de login, alterações na forma como as pessoas entram e
          alterações em configurações, funções, logotipo, confirmações de
          identidade e bloqueios de assinatura. Cada envelope também possui sua
          própria trilha, que o remetente pode exportar na página do envelope.
        </p>

        {audit?.error ? (
          <div className="notice notice-danger" role="alert">
            {audit.error}
          </div>
        ) : null}

        {audit?.chain ? (
          <p
            className={`notice ${audit.chain.ok ? "notice-success" : "notice-danger"}`}
            role="status"
          >
            {audit.chain.ok
              ? `Cadeia de hash íntegra em ${String(audit.chain.events)} eventos.`
              : `A cadeia de hash foi rompida no evento ${String(audit.chain.brokenAtSequence)}: um registro foi alterado ou removido.`}
          </p>
        ) : null}

        {audit?.events ? (
          audit.events.length === 0 ? (
            <p className="text-sm text-(--secondary)">
              Nada registrado ainda.
            </p>
          ) : (
            <ul aria-label="Trilha de auditoria do site" className="space-y-2">
              {audit.events.map((event) => (
                <li className="well p-3 text-sm" key={event.id}>
                  <p className="font-semibold text-(--fg)">
                    {EVENT_LABELS[event.event] ?? event.event}
                    <span className="font-normal text-(--secondary)">
                      {" "}
                      {describeEvent(event)}
                    </span>
                  </p>
                  <p className="text-xs text-(--tertiary)">
                    {new Date(event.createdAt * 1000)
                      .toISOString()
                      .replace("T", " ")
                      .replace(/\.\d{3}Z$/, " UTC")}
                    {event.actorEmail ? ` · ${event.actorEmail}` : ""}
                    {event.ipAddress ? ` · ${event.ipAddress}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </div>
    </div>
  );
}
