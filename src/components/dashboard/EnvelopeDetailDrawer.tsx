"use client";

import {
  AlertTriangleIcon,
  BanIcon,
  BellIcon,
  CheckCircle2Icon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  EyeIcon,
  FilePlus2Icon,
  Loader2Icon,
  PencilIcon,
  PenToolIcon,
  SendIcon,
  ShieldCheckIcon,
  WebhookIcon,
  XCircleIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  formatDateTimePtBr,
  formatEnvelopeStatusPtBr,
  formatRelativeTimePtBr,
  type DashboardSignerSummary,
} from "@/lib/dashboard-envelopes";
import type { WorkspacePermission } from "@/lib/permissions";
import { formatSignerRoleLabel } from "@/lib/signing-format";

type AuditEventItem = {
  actorEmail: string | null;
  actorRole: string;
  createdAt: number;
  eventType: string;
  id: string;
  ipAddress: string | null;
  metadata: Record<string, unknown> | null;
};

type WebhookDeliveryItem = {
  createdAt: number;
  error: string | null;
  event: string;
  id: string;
  statusCode: number | null;
  success: boolean;
};

type EnvelopeSummaryPayload = {
  auditEvents: AuditEventItem[];
  envelope: {
    canDownloadSigned: boolean;
    canVoid: boolean;
    completedAt: number | null;
    createdAt: number;
    declinedAt: number | null;
    expired: boolean;
    expiresAt: number | null;
    id: string;
    sentAt: number | null;
    status: "completed" | "declined" | "draft" | "sent" | "voided";
    title: string;
    voidedAt: number | null;
  };
  signers: DashboardSignerSummary[];
  webhookDeliveries: WebhookDeliveryItem[];
};

type EnvelopeDetailDrawerProps = {
  canEdit?: boolean;
  canInPerson?: boolean;
  effectivePermissions?: WorkspacePermission[];
  envelopeId: string | null;
  isSuperAdmin?: boolean;
  onClose: () => void;
  onEnvelopeMutated?: () => void;
};

function describeAuditEvent(eventType: string): {
  icon: typeof SendIcon;
  label: string;
  tone: string;
} {
  switch (eventType) {
    case "envelope_created":
    case "created":
      return {
        icon: FilePlus2Icon,
        label: "Envelope criado",
        tone: "bg-slate-100 text-slate-700",
      };
    case "envelope_sent":
    case "sent":
      return {
        icon: SendIcon,
        label: "Enviado para assinatura",
        tone: "bg-blue-100 text-blue-700",
      };
    case "document_viewed":
    case "viewed":
      return {
        icon: EyeIcon,
        label: "Documento visualizado",
        tone: "bg-indigo-100 text-indigo-700",
      };
    case "reminder_sent":
    case "nudge_sent":
    case "reminded_manual":
    case "reminded_automatic":
      return {
        icon: BellIcon,
        label: "Lembrete enviado",
        tone: "bg-amber-100 text-amber-800",
      };
    case "signer_signed":
    case "signed":
    case "approver_approved":
      return {
        icon: CheckCircle2Icon,
        label: "Assinatura registrada",
        tone: "bg-emerald-100 text-emerald-700",
      };
    case "envelope_completed":
    case "completed":
      return {
        icon: ShieldCheckIcon,
        label: "Envelope concluído e selado",
        tone: "bg-emerald-100 text-emerald-800",
      };
    case "envelope_declined":
    case "declined":
      return {
        icon: XCircleIcon,
        label: "Recusado pelo signatário",
        tone: "bg-rose-100 text-rose-700",
      };
    case "envelope_voided":
    case "voided":
      return {
        icon: BanIcon,
        label: "Envelope cancelado",
        tone: "bg-slate-200 text-slate-700",
      };
    default:
      return {
        icon: ClockIcon,
        label: eventType.replace(/_/g, " "),
        tone: "bg-slate-100 text-slate-700",
      };
  }
}

function statusBadgeClass(status: string, expired?: boolean): string {
  if (status === "sent" && expired) {
    return "bg-rose-100 text-rose-800";
  }
  switch (status) {
    case "completed":
      return "bg-emerald-100 text-emerald-800";
    case "sent":
      return "bg-amber-100 text-amber-800";
    case "declined":
      return "bg-rose-100 text-rose-800";
    case "voided":
      return "bg-slate-200 text-slate-700";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

export function EnvelopeDetailDrawer({
  canEdit = true,
  canInPerson = true,
  effectivePermissions,
  envelopeId,
  isSuperAdmin = false,
  onClose,
  onEnvelopeMutated,
}: EnvelopeDetailDrawerProps) {
  const router = useRouter();
  const resolvedCanEdit =
    isSuperAdmin ||
    (effectivePermissions
      ? effectivePermissions.includes("envelopes.create")
      : canEdit);
  const resolvedCanInPerson =
    isSuperAdmin ||
    (effectivePermissions
      ? effectivePermissions.includes("envelopes.remind") ||
        effectivePermissions.includes("envelopes.create")
      : canInPerson);

  const [data, setData] = useState<EnvelopeSummaryPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    message: string;
    tone: "error" | "success";
  } | null>(null);
  const [copyingSignerId, setCopyingSignerId] = useState<string | null>(null);
  const [copiedSignerId, setCopiedSignerId] = useState<string | null>(null);
  const [startingInPersonId, setStartingInPersonId] = useState<string | null>(
    null,
  );
  const [isPreparingEdit, setIsPreparingEdit] = useState(false);
  const [isSendingReminder, setIsSendingReminder] = useState(false);
  const [confirmVoidOpen, setConfirmVoidOpen] = useState(false);
  const [isVoiding, setIsVoiding] = useState(false);

  const loadSummary = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    setFeedback(null);
    setConfirmVoidOpen(false);

    try {
      const response = await fetch(
        `/api/envelopes/${encodeURIComponent(id)}/summary`,
        { cache: "no-store" },
      );
      const payload = (await response.json().catch(() => null)) as
        | (EnvelopeSummaryPayload & { error?: string })
        | null;

      if (!response.ok || !payload?.envelope) {
        setError(
          payload?.error ?? "Não foi possível carregar os detalhes agora.",
        );
        setData(null);
        return;
      }

      setData(payload);
    } catch {
      setError("Erro de comunicação ao carregar os detalhes do envelope.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!envelopeId) {
      setData(null);
      setError(null);
      setFeedback(null);
      return;
    }

    void loadSummary(envelopeId);
  }, [envelopeId, loadSummary]);

  useEffect(() => {
    if (!envelopeId) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [envelopeId, onClose]);

  async function handleEditSentAsDraft() {
    if (!envelopeId || isPreparingEdit) {
      return;
    }
    setIsPreparingEdit(true);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/envelopes/${encodeURIComponent(envelopeId)}/copy`,
        { method: "POST" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        id?: string;
      } | null;

      if (!response.ok || !payload?.id) {
        setFeedback({
          message:
            payload?.error ??
            "Não foi possível abrir uma cópia editável deste envelope.",
          tone: "error",
        });
        return;
      }

      onClose();
      router.push(`/envelopes/${encodeURIComponent(payload.id)}/prepare`);
    } catch {
      setFeedback({
        message: "Erro ao preparar edição do envelope.",
        tone: "error",
      });
    } finally {
      setIsPreparingEdit(false);
    }
  }

  async function handleStartInPerson(signerId: string) {
    if (!envelopeId || startingInPersonId) {
      return;
    }
    setStartingInPersonId(signerId);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/envelopes/${encodeURIComponent(envelopeId)}/signers/${encodeURIComponent(signerId)}/in-person`,
        { method: "POST" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        redirectUrl?: string;
      } | null;

      if (!response.ok || !payload?.redirectUrl) {
        setFeedback({
          message:
            payload?.error ??
            "Não foi possível iniciar a assinatura presencial.",
          tone: "error",
        });
        return;
      }

      window.location.assign(payload.redirectUrl);
    } catch {
      setFeedback({
        message: "Erro de comunicação ao iniciar a assinatura presencial.",
        tone: "error",
      });
    } finally {
      setStartingInPersonId(null);
    }
  }

  async function handleCopySignerLink(signerId: string) {
    if (!envelopeId || copyingSignerId) {
      return;
    }
    setCopyingSignerId(signerId);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/envelopes/${encodeURIComponent(envelopeId)}/signers/${encodeURIComponent(signerId)}/link`,
        { method: "POST" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        signingUrl?: string;
      } | null;

      if (!response.ok || !payload?.signingUrl) {
        setFeedback({
          message: payload?.error ?? "Não foi possível gerar o link.",
          tone: "error",
        });
        return;
      }

      await navigator.clipboard.writeText(payload.signingUrl);
      setCopiedSignerId(signerId);
      setFeedback({
        message: "Link de assinatura copiado para a área de transferência!",
        tone: "success",
      });
      window.setTimeout(() => {
        setCopiedSignerId((curr) => (curr === signerId ? null : curr));
      }, 2000);
    } catch {
      setFeedback({
        message: "Não foi possível copiar o link de assinatura.",
        tone: "error",
      });
    } finally {
      setCopyingSignerId(null);
    }
  }

  async function handleSendReminder() {
    if (!envelopeId || isSendingReminder) {
      return;
    }
    setIsSendingReminder(true);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/envelopes/${encodeURIComponent(envelopeId)}/nudge`,
        { method: "POST" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        nextAvailableAtLabel?: string;
      } | null;

      if (!response.ok) {
        setFeedback({
          message:
            payload?.error ??
            (payload?.nextAvailableAtLabel
              ? `Lembrete recente já enviado. Próximo disponível em ${payload.nextAvailableAtLabel}.`
              : "Não foi possível reenviar o lembrete agora."),
          tone: "error",
        });
        return;
      }

      setFeedback({
        message: "Lembrete reenviado aos signatários pendentes.",
        tone: "success",
      });
      await loadSummary(envelopeId);
      onEnvelopeMutated?.();
    } catch {
      setFeedback({
        message: "Erro ao reenviar lembrete.",
        tone: "error",
      });
    } finally {
      setIsSendingReminder(false);
    }
  }

  async function handleVoidEnvelope() {
    if (!envelopeId || isVoiding) {
      return;
    }
    setIsVoiding(true);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/envelopes/${encodeURIComponent(envelopeId)}/void`,
        {
          body: JSON.stringify({ reason: "Cancelado pelo operador no painel." }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível cancelar o envelope.",
          tone: "error",
        });
        return;
      }

      setConfirmVoidOpen(false);
      setFeedback({
        message: "Envelope cancelado com sucesso.",
        tone: "success",
      });
      await loadSummary(envelopeId);
      onEnvelopeMutated?.();
    } catch {
      setFeedback({
        message: "Erro de comunicação ao cancelar o envelope.",
        tone: "error",
      });
    } finally {
      setIsVoiding(false);
    }
  }

  if (!envelopeId) {
    return null;
  }

  const envelope = data?.envelope ?? null;
  const signers = data?.signers ?? [];
  const auditEvents = data?.auditEvents ?? [];
  const webhookDeliveries = data?.webhookDeliveries ?? [];
  const hasPendingSigners =
    envelope?.status === "sent" &&
    !envelope.expired &&
    signers.some((s) => s.signedAt === null);
  const hasCompletedSignature = signers.some((s) => s.signedAt !== null);
  const isSentEditable =
    envelope?.status === "sent" &&
    !envelope.expired &&
    !hasCompletedSignature;

  return (
    <div
      aria-labelledby="drawer-envelope-title"
      aria-modal="true"
      className="fixed inset-0 z-40 flex justify-end"
      role="dialog"
    >
      {/* Backdrop */}
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px] transition-opacity"
        onClick={onClose}
      />

      {/* Drawer lateral */}
      <aside className="relative z-10 flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
        {/* Cabeçalho */}
        <header className="flex items-start justify-between gap-3 border-b border-(--border) px-5 py-4 sm:px-6">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {envelope ? (
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${statusBadgeClass(envelope.status, envelope.expired)}`}
                >
                  {formatEnvelopeStatusPtBr(envelope)}
                </span>
              ) : null}
              <Link
                className="inline-flex items-center gap-1 text-xs font-semibold text-(--accent) hover:underline"
                href={`/envelopes/${encodeURIComponent(envelopeId)}`}
              >
                Abrir página completa
                <ExternalLinkIcon className="size-3" />
              </Link>
            </div>
            <h2
              className="truncate text-lg font-extrabold tracking-[-0.02em] text-(--fg)"
              id="drawer-envelope-title"
            >
              {envelope?.title ?? "Detalhes do envelope"}
            </h2>
          </div>

          <button
            aria-label="Fechar detalhes"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-(--tertiary) transition hover:bg-(--surface) hover:text-(--fg)"
            onClick={onClose}
            type="button"
          >
            <XIcon className="size-4" />
          </button>
        </header>

        {/* Corpo rolável */}
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
          {feedback ? (
            <div
              className={`notice text-sm ${
                feedback.tone === "success" ? "notice-success" : "notice-danger"
              }`}
              role="status"
            >
              {feedback.message}
            </div>
          ) : null}

          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-sm text-(--secondary)">
              <Loader2Icon className="size-6 animate-spin text-(--accent)" />
              Carregando detalhes do envelope…
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-center">
              <AlertTriangleIcon className="mx-auto size-6 text-rose-600" />
              <p className="mt-2 text-sm font-semibold text-rose-800">{error}</p>
            </div>
          ) : envelope ? (
            <>
              {/* Seção 1 — Signatários */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-(--tertiary)">
                    Signatários ({signers.filter((s) => s.signedAt !== null).length}{" "}
                    de {signers.length})
                  </h3>
                </div>

                {signers.length === 0 ? (
                  <p className="text-sm text-(--tertiary)">
                    Nenhum signatário cadastrado neste envelope.
                  </p>
                ) : (
                  <ul className="divide-y divide-(--border) rounded-2xl border border-(--border) bg-(--surface-subtle)">
                    {signers.map((signer) => {
                      const isSigned = signer.signedAt !== null;
                      const isPending =
                        !isSigned &&
                        envelope.status === "sent" &&
                        !envelope.expired;
                      const isCopied = copiedSignerId === signer.id;
                      const isCopying = copyingSignerId === signer.id;

                      return (
                        <li
                          className="flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                          key={signer.id}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-sm font-bold text-(--fg)">
                                {signer.name}
                              </span>
                              <span className="rounded-md bg-white px-1.5 py-0.5 text-[0.6875rem] font-semibold text-(--tertiary) ring-1 ring-(--border)">
                                {formatSignerRoleLabel(signer.role)}
                              </span>
                            </div>
                            <p className="truncate text-xs text-(--secondary)">
                              {signer.email}
                            </p>
                            <p className="text-[0.7rem] text-(--tertiary)">
                              {isSigned
                                ? `Assinado em ${formatDateTimePtBr(signer.signedAt)}`
                                : signer.lastNudgedAt
                                  ? `Pendente · Lembrete ${formatRelativeTimePtBr(signer.lastNudgedAt)}`
                                  : "Pendente"}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {isSigned ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">
                                <CheckCircle2Icon className="size-3.5" />
                                Assinado
                              </span>
                            ) : isPending ? (
                              <>
                                <button
                                  className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-(--border) bg-white px-2.5 text-xs font-medium text-(--fg) transition hover:bg-(--surface) disabled:opacity-50"
                                  disabled={isCopying}
                                  onClick={() =>
                                    void handleCopySignerLink(signer.id)
                                  }
                                  type="button"
                                >
                                  {isCopied ? (
                                    <>
                                      <CheckIcon className="h-3.5 w-3.5 text-emerald-600" />
                                      Copiado!
                                    </>
                                  ) : (
                                    <>
                                      <CopyIcon className="h-3.5 w-3.5" />
                                      Copiar link
                                    </>
                                  )}
                                </button>
                                <button
                                  className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-(--border) bg-white px-2.5 text-xs font-medium text-(--fg) transition hover:bg-(--surface) disabled:opacity-50"
                                  disabled={isSendingReminder}
                                  onClick={() => void handleSendReminder()}
                                  title="Reenviar lembrete"
                                  type="button"
                                >
                                  <BellIcon className="h-3.5 w-3.5" />
                                </button>
                                {resolvedCanInPerson ? (
                                  <button
                                    className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-(--border) bg-white px-2.5 text-xs font-medium text-(--fg) transition hover:bg-(--surface) disabled:opacity-50"
                                    disabled={startingInPersonId !== null}
                                    onClick={() =>
                                      void handleStartInPerson(signer.id)
                                    }
                                    title="Assinar presencialmente"
                                    type="button"
                                  >
                                    {startingInPersonId === signer.id ? (
                                      <Loader2Icon className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <PenToolIcon className="h-3.5 w-3.5" />
                                    )}
                                    Assinar presencialmente
                                  </button>
                                ) : null}
                              </>
                            ) : (
                              <span className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700">
                                Encerrado
                              </span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* Seção 2 — Trilha de Auditoria */}
              <section className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-(--tertiary)">
                  Trilha de Auditoria ({auditEvents.length})
                </h3>

                {auditEvents.length === 0 ? (
                  <p className="text-sm text-(--tertiary)">
                    Nenhum evento de auditoria registrado ainda.
                  </p>
                ) : (
                  <ol className="relative space-y-3 border-l-2 border-(--border) pl-4">
                    {auditEvents.map((ev) => {
                      const meta = describeAuditEvent(ev.eventType);
                      const Icon = meta.icon;
                      return (
                        <li className="relative" key={ev.id}>
                          <span
                            className={`absolute -left-[25px] top-0.5 inline-flex size-5 items-center justify-center rounded-full ring-2 ring-white ${meta.tone}`}
                          >
                            <Icon className="size-3" />
                          </span>
                          <div className="rounded-xl border border-(--border) bg-white px-3 py-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-(--fg)">
                                {meta.label}
                              </span>
                              <span className="text-[0.7rem] text-(--tertiary) tabular-nums">
                                {formatDateTimePtBr(ev.createdAt)}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.72rem] text-(--secondary)">
                              {ev.actorEmail ? (
                                <span>Ator: {ev.actorEmail}</span>
                              ) : null}
                              {ev.ipAddress ? (
                                <span className="font-mono text-(--tertiary)">
                                  IP: {ev.ipAddress}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>

              {/* Seção 3 — Webhooks & Integração */}
              <section className="space-y-3">
                <div className="flex items-center gap-1.5">
                  <WebhookIcon className="size-3.5 text-(--tertiary)" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-(--tertiary)">
                    Webhooks &amp; Integração
                  </h3>
                </div>

                {webhookDeliveries.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-(--border) bg-(--surface-subtle) px-4 py-3 text-xs text-(--tertiary)">
                    Nenhum log de entrega registrado para este envelope.
                  </p>
                ) : (
                  <ul className="divide-y divide-(--border) rounded-2xl border border-(--border) bg-white text-xs">
                    {webhookDeliveries.map((del) => (
                      <li className="space-y-1 px-3.5 py-2.5" key={del.id}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex rounded-md px-2 py-0.5 font-mono text-[0.7rem] font-bold ${
                                del.success
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-rose-100 text-rose-800"
                              }`}
                            >
                              {del.statusCode ?? (del.success ? "200" : "ERR")}
                            </span>
                            <code className="font-semibold text-(--fg)">
                              {del.event}
                            </code>
                          </div>
                          <span className="text-[0.7rem] text-(--tertiary) tabular-nums">
                            {formatDateTimePtBr(del.createdAt)}
                          </span>
                        </div>
                        {del.error ? (
                          <p className="truncate text-[0.7rem] text-rose-700">
                            {del.error}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Confirmação inline de cancelamento */}
              {confirmVoidOpen ? (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm">
                  <p className="font-bold text-rose-900">
                    Confirmar cancelamento do envelope?
                  </p>
                  <p className="mt-1 text-xs leading-5 text-rose-800">
                    Os signatários pendentes perderão o acesso ao link de
                    assinatura. Esta ação não pode ser desfeita.
                  </p>
                  <div className="mt-3 flex items-center justify-end gap-2">
                    <button
                      className="btn-quiet h-9 px-3 text-xs"
                      disabled={isVoiding}
                      onClick={() => setConfirmVoidOpen(false)}
                      type="button"
                    >
                      Voltar
                    </button>
                    <button
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-50"
                      disabled={isVoiding}
                      onClick={() => void handleVoidEnvelope()}
                      type="button"
                    >
                      {isVoiding ? "Cancelando..." : "Sim, cancelar envelope"}
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        {/* Rodapé fixo do Drawer */}
        {envelope ? (
          <footer className="flex flex-wrap items-center justify-between gap-2.5 border-t border-(--border) bg-slate-50/90 px-5 py-3.5 sm:px-6">
            {envelope.status === "draft" && resolvedCanEdit ? (
              <Button
                asChild
                className="h-9 min-h-0 gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap"
                size="sm"
                variant="outline"
              >
                <Link
                  href={`/envelopes/${encodeURIComponent(envelope.id)}/prepare`}
                >
                  <PencilIcon className="h-4 w-4" />
                  Editar
                </Link>
              </Button>
            ) : envelope.canDownloadSigned ? (
              <Button
                asChild
                className="h-9 min-h-0 flex-1 gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap sm:flex-none"
                size="sm"
                variant="default"
              >
                <a
                  href={`/api/envelopes/${encodeURIComponent(envelope.id)}/download?type=signed`}
                >
                  <DownloadIcon className="h-4 w-4" />
                  Baixar PDF assinado
                </a>
              </Button>
            ) : hasPendingSigners ? (
              <div className="flex w-full flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    className="h-9 min-h-0 gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap"
                    disabled={isSendingReminder}
                    onClick={() => void handleSendReminder()}
                    size="sm"
                    type="button"
                    variant="default"
                  >
                    {isSendingReminder ? (
                      <Loader2Icon className="h-4 w-4 animate-spin" />
                    ) : (
                      <BellIcon className="h-4 w-4" />
                    )}
                    Reenviar lembretes
                  </Button>
                  {resolvedCanEdit && isSentEditable ? (
                    <Button
                      className="h-9 min-h-0 gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap"
                      disabled={isPreparingEdit}
                      onClick={() => void handleEditSentAsDraft()}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      {isPreparingEdit ? (
                        <Loader2Icon className="h-4 w-4 animate-spin" />
                      ) : (
                        <PencilIcon className="h-4 w-4" />
                      )}
                      Editar
                    </Button>
                  ) : null}
                </div>
                {envelope.canVoid ? (
                  <Button
                    className="h-9 min-h-0 gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap text-rose-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-800"
                    onClick={() => setConfirmVoidOpen(true)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <BanIcon className="h-4 w-4" />
                    Cancelar
                  </Button>
                ) : null}
              </div>
            ) : (
              <Button
                asChild
                className="h-9 min-h-0 gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap"
                size="sm"
                variant="outline"
              >
                <Link href={`/envelopes/${encodeURIComponent(envelope.id)}`}>
                  Abrir página completa
                  <ExternalLinkIcon className="h-4 w-4" />
                </Link>
              </Button>
            )}
          </footer>
        ) : null}
      </aside>
    </div>
  );
}
