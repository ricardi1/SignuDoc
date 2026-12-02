"use client";

import {
  ArrowLeftIcon,
  BanIcon,
  BellIcon,
  CheckCircle2Icon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  DownloadIcon,
  FileTextIcon,
  HistoryIcon,
  Loader2Icon,
  PencilIcon,
  PenToolIcon,
  UsersIcon,
  WebhookIcon,
  XCircleIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PdfContinuousViewer } from "@/components/signing/PdfContinuousViewer";
import { ShellButton } from "@/components/shared/form-shell";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/cn";
import type { EnvelopeDetailData } from "@/lib/envelopes";
import { formatBrazilDateTimeFromUnix } from "@/lib/format-date";
import { formatSignerRoleLabel } from "@/lib/signing-format";

export type EnvelopeWebhookLogItem = {
  createdAt: number;
  event: string;
  id: string;
  responseBody: string | null;
  statusCode: number | null;
  success: boolean;
};

type SideTab = "audit" | "signers" | "webhooks";
type PdfVariant = "original" | "signed";

type EnvelopeDocumentSplitViewProps = {
  canDownload?: boolean;
  canEdit?: boolean;
  canInPerson?: boolean;
  canRemind?: boolean;
  canVoid?: boolean;
  envelopeId: string;
  externalId: string | null;
  record: EnvelopeDetailData;
  webhookDeliveries: EnvelopeWebhookLogItem[];
};

const STATUS_BADGE: Record<
  EnvelopeDetailData["status"],
  { className: string; label: string }
> = {
  completed: {
    className: "bg-emerald-100 text-emerald-800",
    label: "Concluído",
  },
  declined: {
    className: "bg-rose-100 text-rose-800",
    label: "Recusado",
  },
  draft: {
    className: "bg-slate-100 text-slate-700",
    label: "Rascunho",
  },
  sent: {
    className: "bg-amber-100 text-amber-800",
    label: "Aguardando assinatura",
  },
  voided: {
    className: "bg-slate-200 text-slate-700",
    label: "Cancelado",
  },
};

export function EnvelopeDocumentSplitView({
  canDownload = true,
  canEdit = true,
  canInPerson = true,
  canRemind = true,
  canVoid = true,
  envelopeId,
  externalId,
  record,
  webhookDeliveries,
}: EnvelopeDocumentSplitViewProps) {
  const router = useRouter();
  const isCompleted = record.status === "completed";
  const isDraft = record.status === "draft";
  const isOpen = record.status === "sent";
  const pendingSigners = record.signers.filter(
    (s) => s.status === "pending" || s.status === "waiting",
  );

  const [pdfVariant, setPdfVariant] = useState<PdfVariant>(
    isCompleted ? "signed" : "original",
  );
  const [sideTab, setSideTab] = useState<SideTab>("signers");
  const [copyingSignerId, setCopyingSignerId] = useState<string | null>(null);
  const [copiedSignerId, setCopiedSignerId] = useState<string | null>(null);
  const [startingInPersonId, setStartingInPersonId] = useState<string | null>(
    null,
  );
  const [isReminding, setIsReminding] = useState(false);
  const [isVoidOpen, setIsVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [isVoiding, setIsVoiding] = useState(false);
  const [feedback, setFeedback] = useState<{
    message: string;
    tone: "error" | "success";
  } | null>(null);

  const encodedId = encodeURIComponent(envelopeId);
  const signedPdfUrl = `/api/envelopes/${encodedId}/download?type=signed`;
  const originalPdfUrl = `/api/envelopes/${encodedId}/document`;
  const certificateUrl = `/api/envelopes/${encodedId}/download?type=evidence`;
  const activePdfUrl =
    isCompleted && pdfVariant === "signed" ? signedPdfUrl : originalPdfUrl;

  const statusMeta = STATUS_BADGE[record.status];

  async function handleCopySignerLink(signerId: string) {
    if (copyingSignerId) {
      return;
    }
    setCopyingSignerId(signerId);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/envelopes/${encodedId}/signers/${encodeURIComponent(signerId)}/link`,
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
        message: "Link de assinatura copiado para a área de transferência.",
        tone: "success",
      });
      window.setTimeout(() => {
        setCopiedSignerId((current) => (current === signerId ? null : current));
      }, 2500);
    } catch {
      setFeedback({
        message: "Não foi possível copiar o link de assinatura.",
        tone: "error",
      });
    } finally {
      setCopyingSignerId(null);
    }
  }

  async function handleStartInPerson(signerId: string) {
    if (startingInPersonId) {
      return;
    }
    setStartingInPersonId(signerId);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/envelopes/${encodedId}/signers/${encodeURIComponent(signerId)}/in-person`,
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
        message: "Não foi possível iniciar a assinatura presencial.",
        tone: "error",
      });
    } finally {
      setStartingInPersonId(null);
    }
  }

  async function handleRemind() {
    if (isReminding) {
      return;
    }
    setIsReminding(true);
    setFeedback(null);

    try {
      const response = await fetch(`/api/envelopes/${encodedId}/nudge`, {
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível reenviar o lembrete.",
          tone: "error",
        });
        return;
      }

      setFeedback({
        message: "Lembrete reenviado aos signatários pendentes.",
        tone: "success",
      });
      router.refresh();
    } catch {
      setFeedback({
        message: "Erro ao reenviar o lembrete.",
        tone: "error",
      });
    } finally {
      setIsReminding(false);
    }
  }

  async function handleVoidConfirm() {
    if (isVoiding) {
      return;
    }
    setIsVoiding(true);
    setFeedback(null);

    try {
      const response = await fetch(`/api/envelopes/${encodedId}/void`, {
        body: JSON.stringify({
          reason: voidReason.trim() || undefined,
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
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

      setIsVoidOpen(false);
      setVoidReason("");
      setFeedback({
        message: "Envelope cancelado com sucesso.",
        tone: "success",
      });
      router.refresh();
    } catch {
      setFeedback({
        message: "Erro ao cancelar o envelope.",
        tone: "error",
      });
    } finally {
      setIsVoiding(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Cabeçalho compacto */}
      <header className="panel flex flex-wrap items-center justify-between gap-4 p-4 sm:px-6">
        <div className="min-w-0 space-y-1.5">
          <Link
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-(--secondary) transition hover:text-(--fg)"
            href="/dashboard"
          >
            <ArrowLeftIcon className="size-3.5" />
            Voltar para Envelopes
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
              {record.title}
            </h1>
            <span
              className={cn(
                "inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold",
                statusMeta.className,
              )}
            >
              {statusMeta.label}
            </span>
            {externalId ? (
              <span className="inline-flex rounded-md bg-(--surface-subtle) px-2 py-0.5 font-mono text-xs font-semibold text-(--secondary)">
                Ref: {externalId}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isDraft && canEdit ? (
            <Link
              className="btn-primary inline-flex h-9 items-center gap-1.5 px-3.5 text-xs"
              href={`/envelopes/${encodedId}/prepare`}
            >
              <PencilIcon className="size-3.5" />
              Editar
            </Link>
          ) : null}
          {isOpen && canInPerson && pendingSigners.length === 1 ? (
            <button
              className="btn-primary inline-flex h-9 items-center gap-1.5 px-3.5 text-xs disabled:opacity-50"
              disabled={startingInPersonId !== null}
              onClick={() => void handleStartInPerson(pendingSigners[0]!.id)}
              type="button"
            >
              {startingInPersonId === pendingSigners[0]!.id ? (
                <Loader2Icon className="size-3.5 animate-spin" />
              ) : (
                <PenToolIcon className="size-3.5" />
              )}
              Assinatura Presencial
            </button>
          ) : isOpen && canInPerson && pendingSigners.length > 1 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className="btn-primary inline-flex h-9 items-center gap-1.5 px-3.5 text-xs disabled:opacity-50"
                  disabled={startingInPersonId !== null}
                  type="button"
                >
                  {startingInPersonId !== null ? (
                    <Loader2Icon className="size-3.5 animate-spin" />
                  ) : (
                    <PenToolIcon className="size-3.5" />
                  )}
                  Assinatura Presencial
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                {pendingSigners.map((signer) => (
                  <DropdownMenuItem
                    key={signer.id}
                    onSelect={() => void handleStartInPerson(signer.id)}
                  >
                    <PenToolIcon className="size-3.5" />
                    <span className="truncate">{signer.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          {canDownload && isCompleted ? (
            <a
              className="btn-primary inline-flex h-9 items-center gap-1.5 px-3.5 text-xs"
              href={signedPdfUrl}
            >
              <DownloadIcon className="size-3.5" />
              Baixar PDF assinado
            </a>
          ) : null}
          {canDownload ? (
            <a
              className="btn-quiet inline-flex h-9 items-center gap-1.5 px-3 text-xs"
              href={originalPdfUrl}
              rel="noreferrer"
              target="_blank"
            >
              <FileTextIcon className="size-3.5" />
              Baixar original
            </a>
          ) : null}
          {canDownload &&
          (record.status === "completed" ||
            record.status === "declined" ||
            record.status === "voided") ? (
            <a
              className="btn-quiet inline-flex h-9 items-center gap-1.5 px-3 text-xs"
              href={certificateUrl}
            >
              <DownloadIcon className="size-3.5" />
              Certificado
            </a>
          ) : null}
          {canVoid && isOpen ? (
            <button
              className="btn-quiet btn-quiet-danger inline-flex h-9 items-center gap-1.5 px-3 text-xs"
              onClick={() => setIsVoidOpen(true)}
              type="button"
            >
              <BanIcon className="size-3.5" />
              Cancelar
            </button>
          ) : null}
        </div>
      </header>

      {feedback ? (
        <p
          className={cn(
            "notice",
            feedback.tone === "success" ? "notice-success" : "notice-danger",
          )}
          role={feedback.tone === "error" ? "alert" : "status"}
        >
          {feedback.message}
        </p>
      ) : null}

      {/* Layout em 2 colunas: PDF à esquerda (~65-70%), Painel lateral à direita (~30-35%) */}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_25rem]">
        {/* Coluna principal: Leitor de PDF contínuo */}
        <section className="panel overflow-hidden p-3 sm:p-4">
          {isCompleted ? (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-(--border) pb-3">
              <span className="text-xs font-semibold text-(--secondary)">
                Versão exibida
              </span>
              <div
                className="inline-flex rounded-xl bg-(--surface) p-1"
                role="tablist"
              >
                <button
                  aria-selected={pdfVariant === "signed"}
                  className={cn(
                    "rounded-lg px-3 py-1 text-xs font-semibold transition",
                    pdfVariant === "signed"
                      ? "bg-(--paper) text-(--fg) shadow-xs"
                      : "text-(--secondary) hover:text-(--fg)",
                  )}
                  onClick={() => setPdfVariant("signed")}
                  role="tab"
                  type="button"
                >
                  PDF Assinado
                </button>
                <button
                  aria-selected={pdfVariant === "original"}
                  className={cn(
                    "rounded-lg px-3 py-1 text-xs font-semibold transition",
                    pdfVariant === "original"
                      ? "bg-(--paper) text-(--fg) shadow-xs"
                      : "text-(--secondary) hover:text-(--fg)",
                  )}
                  onClick={() => setPdfVariant("original")}
                  role="tab"
                  type="button"
                >
                  Original
                </button>
              </div>
            </div>
          ) : null}

          <PdfContinuousViewer documentUrl={activePdfUrl} key={activePdfUrl} />
        </section>

        {/* Painel lateral com scroll independente */}
        <aside className="panel flex flex-col overflow-hidden lg:sticky lg:top-20 lg:max-h-[calc(100vh-6.5rem)]">
          {/* Abas compactas */}
          <div
            className="grid grid-cols-3 border-b border-(--border) bg-(--surface)/50 p-1.5"
            role="tablist"
          >
            <button
              aria-selected={sideTab === "signers"}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition",
                sideTab === "signers"
                  ? "bg-(--paper) text-(--fg) shadow-xs"
                  : "text-(--secondary) hover:text-(--fg)",
              )}
              onClick={() => setSideTab("signers")}
              role="tab"
              type="button"
            >
              <UsersIcon className="size-3.5" />
              Signatários
            </button>
            <button
              aria-selected={sideTab === "audit"}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition",
                sideTab === "audit"
                  ? "bg-(--paper) text-(--fg) shadow-xs"
                  : "text-(--secondary) hover:text-(--fg)",
              )}
              onClick={() => setSideTab("audit")}
              role="tab"
              type="button"
            >
              <HistoryIcon className="size-3.5" />
              Auditoria
            </button>
            <button
              aria-selected={sideTab === "webhooks"}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition",
                sideTab === "webhooks"
                  ? "bg-(--paper) text-(--fg) shadow-xs"
                  : "text-(--secondary) hover:text-(--fg)",
              )}
              onClick={() => setSideTab("webhooks")}
              role="tab"
              type="button"
            >
              <WebhookIcon className="size-3.5" />
              Webhooks
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            {sideTab === "signers" ? (
              <div className="space-y-3">
                {record.signers.length === 0 ? (
                  <p className="text-sm text-(--secondary)">
                    Nenhum signatário cadastrado neste envelope.
                  </p>
                ) : (
                  record.signers.map((signer) => {
                    const isPending =
                      isOpen &&
                      (signer.status === "pending" ||
                        signer.status === "waiting");
                    const isSigned = signer.status === "signed";
                    const isDeclined = signer.status === "declined";

                    return (
                      <div
                        className="space-y-2 rounded-xl border border-(--border) bg-(--paper) p-3"
                        key={signer.id}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-(--fg)">
                              {signer.name}
                            </p>
                            <p className="truncate text-xs text-(--secondary)">
                              {signer.email}
                            </p>
                            <p className="mt-0.5 text-[0.7rem] font-semibold text-(--tertiary)">
                              {formatSignerRoleLabel(signer.role ?? "signer")}
                            </p>
                          </div>
                          <span
                            className={cn(
                              "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[0.68rem] font-bold",
                              isSigned
                                ? "bg-emerald-100 text-emerald-800"
                                : isDeclined
                                  ? "bg-rose-100 text-rose-800"
                                  : "bg-amber-100 text-amber-800",
                            )}
                          >
                            {isSigned ? (
                              <CheckCircle2Icon className="size-3" />
                            ) : isDeclined ? (
                              <XCircleIcon className="size-3" />
                            ) : (
                              <ClockIcon className="size-3" />
                            )}
                            {isSigned
                              ? "Assinado"
                              : isDeclined
                                ? "Recusado"
                                : "Pendente"}
                          </span>
                        </div>

                        {signer.statusDateLabel ? (
                          <p className="text-[0.72rem] text-(--tertiary)">
                            {signer.statusDateLabel}
                          </p>
                        ) : null}

                        {isPending && (canRemind || canInPerson) ? (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {canRemind ? (
                              <>
                                <button
                                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-(--border) bg-white px-2.5 text-[0.72rem] font-semibold text-(--fg) transition hover:bg-(--surface) disabled:opacity-50"
                                  disabled={copyingSignerId === signer.id}
                                  onClick={() =>
                                    void handleCopySignerLink(signer.id)
                                  }
                                  type="button"
                                >
                                  {copiedSignerId === signer.id ? (
                                    <>
                                      <CheckIcon className="size-3 text-emerald-600" />
                                      Copiado
                                    </>
                                  ) : (
                                    <>
                                      <CopyIcon className="size-3" />
                                      Copiar link
                                    </>
                                  )}
                                </button>
                                <button
                                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-(--border) bg-white px-2.5 text-[0.72rem] font-semibold text-(--secondary) transition hover:bg-(--surface) disabled:opacity-50"
                                  disabled={isReminding}
                                  onClick={() => void handleRemind()}
                                  type="button"
                                >
                                  {isReminding ? (
                                    <Loader2Icon className="size-3 animate-spin" />
                                  ) : (
                                    <BellIcon className="size-3" />
                                  )}
                                  Reenviar lembrete
                                </button>
                              </>
                            ) : null}
                            {canInPerson ? (
                              <button
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-(--accent)/30 bg-(--accent-softer) px-2.5 text-[0.72rem] font-semibold text-(--accent-ink) transition hover:bg-(--accent-soft) disabled:opacity-50"
                                disabled={startingInPersonId !== null}
                                onClick={() =>
                                  void handleStartInPerson(signer.id)
                                }
                                type="button"
                              >
                                {startingInPersonId === signer.id ? (
                                  <Loader2Icon className="size-3 animate-spin" />
                                ) : (
                                  <PenToolIcon className="size-3" />
                                )}
                                Assinatura Presencial
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>
            ) : sideTab === "audit" ? (
              <ol className="space-y-3">
                {record.timeline.length === 0 ? (
                  <p className="text-sm text-(--secondary)">
                    Nenhum evento registrado ainda.
                  </p>
                ) : (
                  record.timeline.map((item) => (
                    <li
                      className="rounded-xl border border-(--border) bg-(--paper) p-3 text-xs"
                      key={item.id}
                    >
                      <p className="font-semibold text-(--fg)">
                        {item.description}
                      </p>
                      <p className="mt-1 text-[0.7rem] text-(--tertiary)">
                        {item.timestamp}
                      </p>
                    </li>
                  ))
                )}
              </ol>
            ) : (
              <div className="space-y-2.5">
                {webhookDeliveries.length === 0 ? (
                  <p className="text-sm text-(--secondary)">
                    Nenhuma entrega de webhook registrada para este envelope.
                  </p>
                ) : (
                  webhookDeliveries.map((delivery) => (
                    <div
                      className="space-y-1 rounded-xl border border-(--border) bg-(--paper) p-3 text-xs"
                      key={delivery.id}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-(--fg)">
                          {delivery.event}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[0.68rem] font-bold",
                            delivery.success
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-800",
                          )}
                        >
                          {delivery.statusCode
                            ? `HTTP ${delivery.statusCode}`
                            : delivery.success
                              ? "OK"
                              : "Falha"}
                        </span>
                      </div>
                      <p className="text-[0.7rem] text-(--tertiary)">
                        {formatBrazilDateTimeFromUnix(delivery.createdAt)}
                      </p>
                      {!delivery.success && delivery.responseBody ? (
                        <p className="break-all rounded-md bg-rose-50 px-2 py-1 font-mono text-[0.68rem] text-rose-800">
                          {delivery.responseBody.slice(0, 240)}
                        </p>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Modal de cancelamento */}
      <Dialog onOpenChange={setIsVoidOpen} open={isVoidOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancelar envelope</DialogTitle>
            <DialogDescription>
              Os signatários pendentes não poderão mais assinar este documento.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            disabled={isVoiding}
            onChange={(event) => setVoidReason(event.target.value)}
            placeholder="Motivo do cancelamento (opcional)"
            value={voidReason}
          />
          <DialogFooter className="gap-2">
            <ShellButton
              disabled={isVoiding}
              onClick={() => setIsVoidOpen(false)}
              type="button"
              variant="secondary"
            >
              Voltar
            </ShellButton>
            <ShellButton
              loading={isVoiding}
              onClick={() => void handleVoidConfirm()}
              type="button"
              variant="danger"
            >
              Confirmar cancelamento
            </ShellButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
