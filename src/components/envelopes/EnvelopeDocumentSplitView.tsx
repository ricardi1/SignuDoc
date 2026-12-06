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
  MapPinIcon,
  PencilIcon,
  PenToolIcon,
  PhoneIcon,
  SendIcon,
  UsersIcon,
  WebhookIcon,
  XCircleIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { PdfContinuousViewer } from "@/components/signing/PdfContinuousViewer";
import { ShellButton } from "@/components/shared/form-shell";
import { Button } from "@/components/ui/button";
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
import type { WorkspacePermission } from "@/lib/permissions";
import { formatBrazilPhone } from "@/lib/phone";
import { formatSignatureMethodLabel } from "@/lib/signature-fonts";
import { formatSignerRoleLabel } from "@/lib/signing-format";

export type EnvelopeWebhookLogItem = {
  createdAt: number;
  event: string;
  id: string;
  responseBody: string | null;
  statusCode: number | null;
  success: boolean;
};

export type EnvelopeSignerEvidenceItem = {
  channel: "in_person" | "remote";
  createdAt: number;
  geoAccuracy?: number | null;
  geoLat?: number | null;
  geoLng?: number | null;
  geoStatus?: string | null;
  hostLabel: string | null;
  id: string;
  ipAddress: string | null;
  signatureFont: string | null;
  signatureMode: "drawn" | "typed" | null;
  signerEmail: string;
  signerName: string;
  userAgent: string | null;
};

function summarizeUserAgent(ua: string | null): string | null {
  if (!ua?.trim()) {
    return null;
  }
  const browser = /Edg\//i.test(ua)
    ? "Edge"
    : /Chrome\//i.test(ua)
      ? "Chrome"
      : /Firefox\//i.test(ua)
        ? "Firefox"
        : /Safari\//i.test(ua)
          ? "Safari"
          : "Navegador Web";
  const os = /iPhone|iPad|iOS/i.test(ua)
    ? "iOS"
    : /Android/i.test(ua)
      ? "Android"
      : /Mac OS X|Macintosh/i.test(ua)
        ? "macOS"
        : /Windows/i.test(ua)
          ? "Windows"
          : /Linux/i.test(ua)
            ? "Linux"
            : "Dispositivo";
  return `${browser} · ${os}`;
}

type SideTab = "audit" | "signers" | "webhooks";
type PdfVariant = "original" | "signed";

type EnvelopeDocumentSplitViewProps = {
  canDownload?: boolean;
  canEdit?: boolean;
  canInPerson?: boolean;
  canRemind?: boolean;
  canVoid?: boolean;
  effectivePermissions?: WorkspacePermission[];
  envelopeId: string;
  externalId: string | null;
  isSuperAdmin?: boolean;
  record: EnvelopeDetailData;
  signerEvidences?: EnvelopeSignerEvidenceItem[];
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
  queued: {
    className: "bg-indigo-100 text-indigo-800",
    label: "Na fila",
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
  effectivePermissions,
  envelopeId,
  externalId,
  isSuperAdmin = false,
  record,
  signerEvidences = [],
  webhookDeliveries,
}: EnvelopeDocumentSplitViewProps) {
  const router = useRouter();
  const isCompleted = record.status === "completed";
  const isDraft = record.status === "draft";
  const isOpen = record.status === "sent";
  const pendingSigners = record.signers.filter(
    (s) => s.status === "pending" || s.status === "waiting",
  );
  const hasCompletedSignature = record.signers.some(
    (s) => s.status === "signed",
  );
  const isSentEditable = isOpen && !hasCompletedSignature;

  const hasPerm = (permission: WorkspacePermission, fallback: boolean) =>
    isSuperAdmin ||
    (effectivePermissions
      ? effectivePermissions.includes(permission)
      : fallback);

  const resolvedCanDownload = hasPerm("envelopes.download", canDownload);
  const resolvedCanEdit = hasPerm("envelopes.create", canEdit);
  const resolvedCanRemind = hasPerm("envelopes.remind", canRemind);
  const resolvedCanVoid = hasPerm("envelopes.void", canVoid);
  const resolvedCanInPerson =
    isSuperAdmin ||
    (effectivePermissions
      ? effectivePermissions.includes("envelopes.remind") ||
        effectivePermissions.includes("envelopes.create")
      : canInPerson);

  const [pdfVariant, setPdfVariant] = useState<PdfVariant>(
    isCompleted ? "signed" : "original",
  );
  const [sideTab, setSideTab] = useState<SideTab>("signers");
  const [signers, setSigners] = useState(() => record.signers);
  const [editingSignerId, setEditingSignerId] = useState<string | null>(null);
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editContactError, setEditContactError] = useState<string | null>(null);
  const [savingContactMode, setSavingContactMode] = useState<
    "save" | "save_and_resend" | null
  >(null);
  const [copyingSignerId, setCopyingSignerId] = useState<string | null>(null);
  const [copiedSignerId, setCopiedSignerId] = useState<string | null>(null);

  useEffect(() => {
    setSigners(record.signers);
  }, [record.signers]);

  function openEditContact(signer: EnvelopeDetailData["signers"][number]) {
    setEditingSignerId(signer.id);
    setEditEmail(signer.email);
    setEditPhone(signer.phone ? formatBrazilPhone(signer.phone) : "");
    setEditContactError(null);
  }

  function closeEditContact() {
    if (savingContactMode) {
      return;
    }
    setEditingSignerId(null);
    setEditContactError(null);
  }

  async function handleSaveSignerContact(
    signerId: string,
    resendInvite: boolean,
  ) {
    if (savingContactMode) {
      return;
    }

    const trimmedEmail = editEmail.trim();
    const trimmedPhone = editPhone.trim();

    if (!trimmedEmail) {
      setEditContactError("Informe um endereço de e-mail válido.");
      return;
    }

    setSavingContactMode(resendInvite ? "save_and_resend" : "save");
    setEditContactError(null);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/envelopes/${encodedId}/signers/${encodeURIComponent(signerId)}`,
        {
          body: JSON.stringify({
            email: trimmedEmail,
            phone: trimmedPhone ? trimmedPhone : null,
            resendInvite,
          }),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        email?: string;
        error?: string;
        invitationSent?: boolean;
        name?: string;
        phone?: string | null;
        whatsappSent?: boolean;
      } | null;

      if (!response.ok || !payload?.email) {
        setEditContactError(
          payload?.error ?? "Não foi possível atualizar o contato do signatário.",
        );
        return;
      }

      setSigners((current) =>
        current.map((s) =>
          s.id === signerId
            ? {
                ...s,
                email: payload.email ?? s.email,
                phone: payload.phone ?? null,
              }
            : s,
        ),
      );
      setEditingSignerId(null);
      setFeedback({
        message: resendInvite
          ? payload.whatsappSent
            ? "Contato atualizado e convite reenviado por e-mail e WhatsApp."
            : "Contato atualizado e convite reenviado."
          : "Contato do signatário atualizado com sucesso.",
        tone: "success",
      });
      router.refresh();
    } catch {
      setEditContactError("Erro de comunicação ao atualizar o contato.");
    } finally {
      setSavingContactMode(null);
    }
  }
  const [startingInPersonId, setStartingInPersonId] = useState<string | null>(
    null,
  );
  const [isPreparingEdit, setIsPreparingEdit] = useState(false);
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

  async function handleEditSentAsDraft() {
    if (isPreparingEdit) {
      return;
    }
    setIsPreparingEdit(true);
    setFeedback(null);

    try {
      const response = await fetch(`/api/envelopes/${encodedId}/copy`, {
        method: "POST",
      });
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
          {resolvedCanEdit && isDraft ? (
            <Button
              asChild
              className="h-9 min-h-0 gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap"
              size="sm"
              variant="outline"
            >
              <Link href={`/envelopes/${encodedId}/prepare`}>
                <PencilIcon className="h-4 w-4" />
                Editar
              </Link>
            </Button>
          ) : resolvedCanEdit && isSentEditable ? (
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
          {isOpen && resolvedCanInPerson && pendingSigners.length === 1 ? (
            <Button
              className="h-9 min-h-0 gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap"
              disabled={startingInPersonId !== null}
              onClick={() => void handleStartInPerson(pendingSigners[0]!.id)}
              size="sm"
              type="button"
              variant="outline"
            >
              {startingInPersonId === pendingSigners[0]!.id ? (
                <Loader2Icon className="h-4 w-4 animate-spin" />
              ) : (
                <PenToolIcon className="h-4 w-4" />
              )}
              Assinar presencialmente
            </Button>
          ) : isOpen && resolvedCanInPerson && pendingSigners.length > 1 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  className="h-9 min-h-0 gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap"
                  disabled={startingInPersonId !== null}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {startingInPersonId !== null ? (
                    <Loader2Icon className="h-4 w-4 animate-spin" />
                  ) : (
                    <PenToolIcon className="h-4 w-4" />
                  )}
                  Assinar presencialmente
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                {pendingSigners.map((signer) => (
                  <DropdownMenuItem
                    key={signer.id}
                    onSelect={() => void handleStartInPerson(signer.id)}
                  >
                    <PenToolIcon className="h-4 w-4" />
                    <span className="truncate">{signer.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          {resolvedCanDownload && isCompleted ? (
            <Button
              asChild
              className="h-9 min-h-0 gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap"
              size="sm"
              variant="default"
            >
              <a href={signedPdfUrl}>
                <DownloadIcon className="h-4 w-4" />
                Baixar PDF assinado
              </a>
            </Button>
          ) : null}
          {resolvedCanDownload ? (
            <Button
              asChild
              className="h-9 min-h-0 gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap"
              size="sm"
              variant="outline"
            >
              <a href={originalPdfUrl} rel="noreferrer" target="_blank">
                <FileTextIcon className="h-4 w-4" />
                Baixar original
              </a>
            </Button>
          ) : null}
          {resolvedCanDownload &&
          (record.status === "completed" ||
            record.status === "declined" ||
            record.status === "voided") ? (
            <Button
              asChild
              className="h-9 min-h-0 gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap"
              size="sm"
              variant="outline"
            >
              <a href={certificateUrl}>
                <DownloadIcon className="h-4 w-4" />
                Certificado
              </a>
            </Button>
          ) : null}
          {resolvedCanVoid && isOpen ? (
            <Button
              className="h-9 min-h-0 gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap text-rose-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-800"
              onClick={() => setIsVoidOpen(true)}
              size="sm"
              type="button"
              variant="outline"
            >
              <BanIcon className="h-4 w-4" />
              Cancelar
            </Button>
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
                {signers.length === 0 ? (
                  <p className="text-sm text-(--secondary)">
                    Nenhum signatário cadastrado neste envelope.
                  </p>
                ) : (
                  signers.map((signer) => {
                    const isPending =
                      isOpen &&
                      (signer.status === "pending" ||
                        signer.status === "waiting");
                    const isSigned = signer.status === "signed";
                    const isDeclined = signer.status === "declined";
                    const isEditingThis = editingSignerId === signer.id;
                    const canEditContact =
                      isPending && (resolvedCanRemind || resolvedCanEdit);
                    const formattedPhone = signer.phone
                      ? formatBrazilPhone(signer.phone)
                      : null;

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
                            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-(--secondary)">
                              <PhoneIcon
                                aria-hidden="true"
                                className="size-3 shrink-0 text-(--tertiary)"
                              />
                              {formattedPhone ? (
                                <span className="font-medium text-(--fg)">
                                  {formattedPhone}
                                </span>
                              ) : (
                                <span className="italic text-(--tertiary)">
                                  WhatsApp não informado
                                </span>
                              )}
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

                        {isEditingThis ? (
                          <div className="space-y-2.5 rounded-xl border border-(--border) bg-(--surface-subtle) p-3">
                            <div className="space-y-1">
                              <label
                                className="block text-[0.72rem] font-semibold text-(--secondary)"
                                htmlFor={`edit-signer-email-${signer.id}`}
                              >
                                E-mail
                              </label>
                              <input
                                className="field-input h-9 w-full text-xs"
                                disabled={savingContactMode !== null}
                                id={`edit-signer-email-${signer.id}`}
                                onChange={(event) =>
                                  setEditEmail(event.target.value)
                                }
                                placeholder="email@exemplo.com"
                                type="email"
                                value={editEmail}
                              />
                            </div>
                            <div className="space-y-1">
                              <label
                                className="block text-[0.72rem] font-semibold text-(--secondary)"
                                htmlFor={`edit-signer-phone-${signer.id}`}
                              >
                                WhatsApp
                              </label>
                              <input
                                className="field-input h-9 w-full text-xs"
                                disabled={savingContactMode !== null}
                                id={`edit-signer-phone-${signer.id}`}
                                inputMode="tel"
                                maxLength={16}
                                onChange={(event) =>
                                  setEditPhone(
                                    formatBrazilPhone(event.target.value),
                                  )
                                }
                                placeholder="(75) 99999-9999"
                                type="tel"
                                value={editPhone}
                              />
                            </div>

                            {editContactError ? (
                              <p
                                className="text-xs font-medium text-rose-700"
                                role="alert"
                              >
                                {editContactError}
                              </p>
                            ) : null}

                            <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                              <button
                                className="inline-flex h-8 items-center rounded-lg border border-(--border) bg-white px-2.5 text-xs font-medium text-(--secondary) transition hover:bg-(--surface) disabled:opacity-50"
                                disabled={savingContactMode !== null}
                                onClick={closeEditContact}
                                type="button"
                              >
                                Cancelar
                              </button>
                              <button
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-(--border) bg-white px-2.5 text-xs font-semibold text-(--fg) transition hover:bg-(--surface) disabled:opacity-50"
                                disabled={savingContactMode !== null}
                                onClick={() =>
                                  void handleSaveSignerContact(signer.id, false)
                                }
                                type="button"
                              >
                                {savingContactMode === "save" ? (
                                  <Loader2Icon className="size-3.5 animate-spin" />
                                ) : null}
                                Salvar
                              </button>
                              <button
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-(--accent) px-2.5 text-xs font-semibold text-white transition hover:opacity-95 disabled:opacity-50"
                                disabled={savingContactMode !== null}
                                onClick={() =>
                                  void handleSaveSignerContact(signer.id, true)
                                }
                                type="button"
                              >
                                {savingContactMode === "save_and_resend" ? (
                                  <Loader2Icon className="size-3.5 animate-spin" />
                                ) : (
                                  <SendIcon className="size-3" />
                                )}
                                Salvar e reenviar convite
                              </button>
                            </div>
                          </div>
                        ) : isPending &&
                          (resolvedCanRemind ||
                            resolvedCanInPerson ||
                            canEditContact) ? (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {canEditContact ? (
                              <button
                                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-(--border) bg-white px-2.5 text-xs font-medium text-(--fg) transition hover:bg-(--surface)"
                                onClick={() => openEditContact(signer)}
                                type="button"
                              >
                                <PencilIcon className="h-3.5 w-3.5" />
                                Editar contato
                              </button>
                            ) : null}
                            {resolvedCanRemind ? (
                              <>
                                <button
                                  className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-(--border) bg-white px-2.5 text-xs font-medium text-(--fg) transition hover:bg-(--surface) disabled:opacity-50"
                                  disabled={copyingSignerId === signer.id}
                                  onClick={() =>
                                    void handleCopySignerLink(signer.id)
                                  }
                                  type="button"
                                >
                                  {copiedSignerId === signer.id ? (
                                    <>
                                      <CheckIcon className="h-3.5 w-3.5 text-emerald-600" />
                                      Copiado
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
                                  disabled={isReminding}
                                  onClick={() => void handleRemind()}
                                  type="button"
                                >
                                  {isReminding ? (
                                    <Loader2Icon className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <BellIcon className="h-3.5 w-3.5" />
                                  )}
                                  Reenviar lembrete
                                </button>
                              </>
                            ) : null}
                            {resolvedCanInPerson ? (
                              <button
                                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-(--border) bg-white px-2.5 text-xs font-medium text-(--fg) transition hover:bg-(--surface) disabled:opacity-50"
                                disabled={startingInPersonId !== null}
                                onClick={() =>
                                  void handleStartInPerson(signer.id)
                                }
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
                          </div>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>
            ) : sideTab === "audit" ? (
              <div className="space-y-4">
                {signerEvidences.length > 0 ? (
                  <div className="space-y-2.5">
                    <p className="text-[0.7rem] font-bold uppercase tracking-wider text-(--tertiary)">
                      Evidências dos signatários
                    </p>
                    {signerEvidences.map((ev) => {
                      const methodLabel = formatSignatureMethodLabel(
                        ev.signatureMode,
                        ev.signatureFont,
                      );
                      const uaSummary = summarizeUserAgent(ev.userAgent);
                      return (
                        <div
                          className="space-y-1.5 rounded-xl border border-(--border) bg-(--surface-subtle) p-3 text-xs"
                          key={ev.id}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-bold text-(--fg)">
                              {ev.signerName}
                            </span>
                            <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[0.68rem] font-semibold text-(--secondary) ring-1 ring-(--border)">
                              {ev.channel === "in_person"
                                ? "Presencial"
                                : "Remota"}
                            </span>
                          </div>
                          <p className="text-[0.72rem] text-(--secondary)">
                            {formatBrazilDateTimeFromUnix(ev.createdAt)}{" "}
                            <span className="text-(--tertiary)">
                              (America/Sao_Paulo · UTC-3)
                            </span>
                          </p>
                          {ev.ipAddress ? (
                            <p className="font-mono text-[0.72rem] text-(--fg)">
                              IP: {ev.ipAddress}
                            </p>
                          ) : null}
                          {ev.geoStatus ? (
                            <p className="flex items-center gap-1 text-[0.72rem] text-(--secondary)">
                              <MapPinIcon
                                aria-hidden="true"
                                className="size-3 shrink-0 text-(--tertiary)"
                              />
                              <span>
                                Localização:{" "}
                                {(ev.geoStatus === "captured" ||
                                  ev.geoStatus === "granted") &&
                                typeof ev.geoLat === "number" &&
                                typeof ev.geoLng === "number"
                                  ? `${ev.geoLat.toFixed(4)}, ${ev.geoLng.toFixed(4)}${
                                      typeof ev.geoAccuracy === "number"
                                        ? ` (±${Math.round(ev.geoAccuracy)}m)`
                                        : ""
                                    }`
                                  : ev.geoStatus === "opted_out" ||
                                      ev.geoStatus === "skipped"
                                    ? "Não compartilhada pelo signatário"
                                    : "Não disponível"}
                              </span>
                            </p>
                          ) : null}
                          {methodLabel ? (
                            <p className="text-[0.72rem] text-(--secondary)">
                              Método: <strong>{methodLabel}</strong>
                            </p>
                          ) : null}
                          {uaSummary ? (
                            <p className="text-[0.72rem] text-(--tertiary)">
                              Dispositivo: {uaSummary}
                            </p>
                          ) : null}
                          {ev.channel === "in_person" && ev.hostLabel ? (
                            <p className="text-[0.72rem] text-(--tertiary)">
                              Operador: {ev.hostLabel}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}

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
              </div>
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
