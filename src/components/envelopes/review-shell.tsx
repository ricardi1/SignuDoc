"use client";

import { useEffect, useRef, useState } from "react";

import { DocumentThumbnail } from "@/components/shared/document-thumbnail";
import { EnvelopeOrganizationPicker } from "@/components/organization/envelope-organization-picker";
import { ShellButton } from "@/components/shared/form-shell";
import { PageHeader } from "@/components/shared/page-header";
import { StatusPanel } from "@/components/shared/status-panel";
import { StepIndicator } from "@/components/shared/step-indicator";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ReviewEnvelopeData } from "@/lib/envelopes";
import { PERMITTED_USE_PATH } from "@/lib/permitted-uses";
import { formatReminderInterval } from "@/lib/services/reminders";
import {
  DEFAULT_ENVELOPE_DEADLINE_DAYS,
  DEFAULT_ENVELOPE_REMINDER_DAYS,
  ENVELOPE_DEADLINE_DAY_OPTIONS,
  ENVELOPE_REMINDER_DAY_OPTIONS,
} from "@/lib/types/domain";
import { getSignerPalette } from "./signer-palette";

const envelopeSteps = ["Enviar PDF", "Signatários", "Campos", "Revisar"];
const redirectDelayMs = 1200;
const defaultSendErrorMessage = "Falha ao enviar. Tente novamente.";

type ReviewShellProps = {
  envelopeId: string;
  initialState?: "error";
  record?: ReviewEnvelopeData;
};

type ReviewRecordView = {
  copyRecipients: readonly { email: string; id: string; name: string }[];
  filename: string;
  pageCount: number;
  signers: readonly ReviewSigner[];
  sizeLabel: string;
  title: string;
};

type ReviewFieldSummaryLabel =
  | "Dropdown"
  | "Number"
  | "Radio group"
  | "Checkbox"
  | "Date"
  | "Initials"
  | "Name"
  | "Signature"
  | "Text";

type ReviewSigner = {
  color?: string;
  email: string;
  fieldSummaries: readonly ReviewFieldSummaryLabel[];
  id: string;
  name: string;
  order: number;
  /** An approver approves or rejects, with no fields. */
  role?: "approver" | "signer" | "witness";
  /** Signers who share a step sign at the same time. */
  step?: number;
  tint?: string;
};

type SendPhase = "error" | "idle" | "sending";

type SignatureLevel = "advanced" | "qualified" | "simple";

function describeSignatureLevel(level: SignatureLevel, providerName: string) {
  switch (level) {
    case "advanced":
      return `Assinaturas eletrônicas avançadas via ${providerName}`;
    case "qualified":
      return `Assinaturas eletrônicas qualificadas via ${providerName}`;
    default:
      return "Assinaturas SignuDoc";
  }
}

function buildSuccessMessage(firstSignerName: string) {
  return `Envelope enviado. ${firstSignerName} foi notificado.`;
}

export function ReviewShell({
  envelopeId,
  initialState,
  record,
}: ReviewShellProps) {
  const [deadlineDays, setDeadlineDays] = useState<number>(
    DEFAULT_ENVELOPE_DEADLINE_DAYS,
  );
  const [reminderDays, setReminderDays] = useState<number | null>(
    DEFAULT_ENVELOPE_REMINDER_DAYS,
  );
  const [signatureLevel, setSignatureLevel] =
    useState<SignatureLevel>("simple");
  const [requireWhatsappOtp, setRequireWhatsappOtp] = useState(false);
  const [requestGeolocation, setRequestGeolocation] = useState(false);
  const [isConfirmationOpen, setIsConfirmationOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sendPhase, setSendPhase] = useState<SendPhase>("idle");
  const [sendError, setSendError] = useState<string | null>(null);
  const sendTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (sendTimeoutRef.current) {
        window.clearTimeout(sendTimeoutRef.current);
      }
    };
  }, []);

  function closeConfirmation() {
    if (sendPhase === "sending") {
      return;
    }

    setSendPhase("idle");
    setIsConfirmationOpen(false);
  }

  function openConfirmation() {
    setNotice(null);
    setSendError(null);
    setSendPhase("idle");
    setIsConfirmationOpen(true);
  }

  async function handleConfirmSend() {
    if (sendPhase === "sending") {
      return;
    }

    if (sendTimeoutRef.current) {
      window.clearTimeout(sendTimeoutRef.current);
      sendTimeoutRef.current = null;
    }

    setSendError(null);
    setSendPhase("sending");

    try {
      const response = await fetch(`/api/envelopes/${envelopeId}/send`, {
        body: JSON.stringify({
          expiresInDays: deadlineDays,
          permittedUseConfirmed: true,
          reminderIntervalDays: reminderDays,
          requestGeolocation,
          requireWhatsappOtp,
          ...(record?.signingProvider ? { signatureLevel } : {}),
        }),
        headers: {
          "content-type": "application/json",
        },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        notifiedSignerName?: string;
        redirectPath?: string;
      } | null;

      if (!response.ok) {
        setSendError(payload?.error ?? defaultSendErrorMessage);
        setSendPhase("error");
        return;
      }

      const notifiedSignerName =
        payload?.notifiedSignerName?.trim() ||
        firstSigner?.name ||
        "Signatário 1";
      const redirectPath = payload?.redirectPath || `/envelopes/${envelopeId}`;

      setIsConfirmationOpen(false);
      setNotice(buildSuccessMessage(notifiedSignerName));
      setSendPhase("idle");
      sendTimeoutRef.current = window.setTimeout(() => {
        window.location.assign(redirectPath);
      }, redirectDelayMs);
    } catch {
      setSendError(defaultSendErrorMessage);
      setSendPhase("error");
    }
  }

  if (initialState === "error") {
    return (
      <div className="space-y-5">
        <PageHeader
          description="Etapa 4 de 4 - Revisar e enviar"
          title="Novo envelope"
        />
        <StepIndicator current={4} steps={envelopeSteps} />
        <StatusPanel
          footer={
            <ShellButton
              onClick={() => window.location.reload()}
              variant="secondary"
            >
              Tentar novamente
            </ShellButton>
          }
          description="Não foi possível carregar o resumo deste rascunho. Tente novamente após verificar as etapas anteriores."
          title="Não foi possível carregar o resumo de revisão"
          tone="error"
        />
      </div>
    );
  }

  if (!record || record.isEmpty) {
    return (
      <div className="space-y-5">
        <PageHeader
          description="Etapa 4 de 4 - Revisar e enviar"
          title="Novo envelope"
        />
        <StepIndicator current={4} steps={envelopeSteps} />
        <StatusPanel
          action={{
            href: `/envelopes/${envelopeId}/prepare`,
            label: "Voltar para preparar",
          }}
          description="Adicione signatários e posicione campos antes de revisar o resumo final deste envelope."
          eyebrow="Rascunho incompleto"
          title="Nada para revisar ainda"
        />
      </div>
    );
  }

  const activeRecord: ReviewRecordView = {
    copyRecipients: record.copyRecipients ?? [],
    filename: record.filename,
    pageCount: record.pageCount,
    signers: record.signers.map((signer) => ({ ...signer })),
    sizeLabel: record.sizeLabel,
    title: record.title,
  };
  const disabledReason = record.disabledReason ?? null;
  const firstSigner = activeRecord.signers[0];
  const stepOf = (signer: ReviewSigner) => signer.step ?? signer.order;
  const firstStep = firstSigner ? stepOf(firstSigner) : 1;
  // Everyone in the first step is invited when the envelope is sent.
  const firstStepNames = activeRecord.signers
    .filter((signer) => stepOf(signer) === firstStep)
    .map((signer) => signer.name);
  const signsAtTheSameTime =
    new Set(activeRecord.signers.map(stepOf)).size <
    activeRecord.signers.length;
  // A signature in a signer's own name goes on top of the one before it, so
  // those signers cannot sign at the same time.
  const providerLevelBlocked =
    signsAtTheSameTime && signatureLevel !== "simple";
  const canSend = Boolean(record.canSend) && !providerLevelBlocked;

  return (
    <div className="space-y-5">
      <PageHeader
        description="Etapa 4 de 4 - Revisar e enviar"
        title="Novo envelope"
      />

      <StepIndicator current={4} steps={envelopeSteps} />

      {notice ? (
        <section className="notice notice-success" role="status">
          <p>{notice}</p>
          <p className="mt-0.5 font-medium text-(--secondary)">
            Abrindo a página de detalhes do envelope...
          </p>
        </section>
      ) : null}

      <section
        className="panel p-5 sm:p-8"
        data-animate="enter"
        data-animate-delay="2"
      >
        <div className="grid gap-5 lg:grid-cols-[minmax(0,0.4fr)_minmax(0,0.6fr)]">
          <article className="well flex flex-col gap-5 p-5 sm:p-6">
            <p className="section-eyebrow">Documento</p>
            <div className="flex h-56 items-center justify-center">
              <DocumentThumbnail
                envelopeId={envelopeId}
                title={activeRecord.title}
              />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-[1.375rem] font-extrabold leading-tight text-(--fg)">
                {activeRecord.title}
              </h2>
              <p className="text-sm leading-6 text-(--secondary)">
                {activeRecord.filename} - {activeRecord.pageCount}{" "}
                {activeRecord.pageCount === 1 ? "página" : "páginas"} -{" "}
                {activeRecord.sizeLabel}
              </p>
            </div>
          </article>

          <article className="min-w-0">
            <div className="flex items-center justify-between gap-3 px-1">
              <h2 className="text-lg font-extrabold text-(--fg)">
                Ordem de assinatura
              </h2>
              <span className="pill pill-neutral">
                {activeRecord.signers.length}{" "}
                {activeRecord.signers.length === 1
                  ? "signatário"
                  : "signatários"}
              </span>
            </div>

            <ol className="mt-4 space-y-3">
              {activeRecord.signers.map((signer, index) => {
                const palette =
                  signer.color && signer.tint
                    ? { color: signer.color, tint: signer.tint }
                    : getSignerPalette(index);

                return (
                  <li className="well p-4" key={signer.id}>
                    <div className="flex items-start gap-3.5">
                      <span
                        className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold"
                        style={{
                          backgroundColor: palette.tint,
                          color: palette.color,
                        }}
                      >
                        {signsAtTheSameTime ? stepOf(signer) : signer.order}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <p className="truncate text-[0.9375rem] font-bold text-(--fg)">
                              {signer.name}
                            </p>
                            <p className="truncate text-sm text-(--secondary)">
                              {signer.email}
                            </p>
                          </div>
                          <span
                            className="pill w-fit"
                            style={{
                              backgroundColor: palette.tint,
                              color: palette.color,
                            }}
                          >
                            <span
                              aria-hidden="true"
                              className="size-2 rounded-full"
                              style={{ backgroundColor: palette.color }}
                            />
                            Signatário {signer.order}
                            {signer.role === "approver" ? " · Aprovador" : ""}
                          </span>
                        </div>

                        {signer.role === "approver" ? (
                          <p className="mt-2 text-sm leading-6 text-(--tertiary)">
                            Aprova ou rejeita o documento. Sem campos.
                          </p>
                        ) : (
                          <p
                            className={`mt-2 text-sm leading-6 ${
                              signer.fieldSummaries.includes("Signature")
                                ? "text-(--tertiary)"
                                : "font-semibold text-(--danger)"
                            }`}
                          >
                            {formatSignerFieldSummary(signer.fieldSummaries)}
                          </p>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>

            {activeRecord.copyRecipients.length > 0 ? (
              <div className="well mt-3 p-4">
                <p className="text-[0.9375rem] font-bold text-(--fg)">
                  Cópias quando todos tiverem assinado
                </p>
                <ul className="mt-2 space-y-1 text-sm leading-6 text-(--secondary)">
                  {activeRecord.copyRecipients.map((recipient) => (
                    <li className="truncate" key={recipient.id}>
                      {recipient.name} · {recipient.email}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <p className="notice notice-accent mt-4 font-medium">
              {signsAtTheSameTime
                ? "Após o envio, todos com o número 1 receberão um e-mail com o link para assinar. Signatários com o mesmo número assinam ao mesmo tempo, e o próximo número é convidado assim que todos concluírem."
                : "Após o envio, o Signatário 1 receberá um e-mail com o link para assinar. Cada signatário é notificado na ordem, após a conclusão do anterior."}
            </p>

            <div className="well mt-4 p-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-1.5">
                  <span className="text-[0.8125rem] font-semibold text-(--secondary)">
                    Prazo para assinatura
                  </span>
                  <select
                    className="field-input"
                    disabled={sendPhase === "sending" || Boolean(notice)}
                    onChange={(event) =>
                      setDeadlineDays(Number(event.target.value))
                    }
                    value={deadlineDays}
                  >
                    {ENVELOPE_DEADLINE_DAY_OPTIONS.map((days) => (
                      <option key={days} value={days}>
                        {days} dias
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[0.8125rem] font-semibold text-(--secondary)">
                    Lembretes automáticos
                  </span>
                  <select
                    className="field-input"
                    disabled={sendPhase === "sending" || Boolean(notice)}
                    onChange={(event) =>
                      setReminderDays(
                        event.target.value === "off"
                          ? null
                          : Number(event.target.value),
                      )
                    }
                    value={reminderDays ?? "off"}
                  >
                    <option value="off">{formatReminderInterval(null)}</option>
                    {ENVELOPE_REMINDER_DAY_OPTIONS.map((days) => (
                      <option key={days} value={days}>
                        {formatReminderInterval(days)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="mt-3 text-sm leading-6 text-(--secondary)">
                Os links de assinatura deixam de funcionar após o prazo. Os
                lembretes são enviados ao signatário da vez até que ele assine.
                Você pode alterar ambos depois no envelope.
              </p>
            </div>

            {record.signingProvider ? (
              <div className="well mt-4 p-4">
                <label className="grid gap-1.5">
                  <span className="text-[0.8125rem] font-semibold text-(--secondary)">
                    Tipo de assinatura
                  </span>
                  <select
                    className="field-input"
                    disabled={sendPhase === "sending" || Boolean(notice)}
                    onChange={(event) =>
                      setSignatureLevel(event.target.value as SignatureLevel)
                    }
                    value={signatureLevel}
                  >
                    {(["simple", "advanced", "qualified"] as const).map(
                      (level) => (
                        <option key={level} value={level}>
                          {describeSignatureLevel(
                            level,
                            record.signingProvider!.name,
                          )}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <p className="mt-3 text-sm leading-6 text-(--secondary)">
                  {signatureLevel === "simple"
                    ? "Os signatários assinam aqui, e o PDF finalizado é selado por esta instalação."
                    : `Cada signatário comprova sua identidade em ${record.signingProvider.name} e assina com um certificado em seu próprio nome. ${signatureLevel === "qualified" ? "Uma assinatura qualificada exige um certificado qualificado, que nem todo signatário possui. " : ""}Qual tipo um documento exige é uma questão jurídica; isto não constitui aconselhamento jurídico.`}
                </p>
                {providerLevelBlocked ? (
                  <p className="notice notice-danger mt-3" role="alert">
                    Essas assinaturas são adicionadas uma após a outra, portanto
                    os signatários não podem assinar ao mesmo tempo. Atribua a
                    cada signatário sua própria etapa ou escolha Assinaturas
                    SignuDoc.
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="well mt-4 space-y-3 p-4">
              <p className="text-[0.8125rem] font-semibold text-(--secondary)">
                Segurança e evidências adicionais
              </p>
              <label className="flex items-start gap-2.5 text-sm text-(--fg)">
                <input
                  checked={requireWhatsappOtp}
                  className="mt-0.5 size-4 shrink-0 cursor-pointer accent-(--accent)"
                  disabled={sendPhase === "sending" || Boolean(notice)}
                  onChange={(event) =>
                    setRequireWhatsappOtp(event.target.checked)
                  }
                  type="checkbox"
                />
                <span>
                  <span className="font-semibold">
                    Exigir código OTP via WhatsApp
                  </span>
                  <span className="block text-xs text-(--secondary)">
                    Envia um código numérico de 6 dígitos pelo WhatsApp (válido
                    por 10 min) para signatários com número cadastrado.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 text-sm text-(--fg)">
                <input
                  checked={requestGeolocation}
                  className="mt-0.5 size-4 shrink-0 cursor-pointer accent-(--accent)"
                  disabled={sendPhase === "sending" || Boolean(notice)}
                  onChange={(event) =>
                    setRequestGeolocation(event.target.checked)
                  }
                  type="checkbox"
                />
                <span>
                  <span className="font-semibold">
                    Solicitar geolocalização opcional (GPS)
                  </span>
                  <span className="block text-xs text-(--secondary)">
                    Pede permissão opcional de localização na assinatura para
                    registrar latitude, longitude e precisão no certificado.
                  </span>
                </span>
              </label>
            </div>
          </article>
        </div>

        <div className="mt-5">
          <EnvelopeOrganizationPicker envelopeId={envelopeId} />
        </div>

        {disabledReason ? (
          <div className="notice notice-danger mt-5" role="alert">
            <p>{disabledReason}</p>
          </div>
        ) : null}

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <ShellButton
            href={`/envelopes/${envelopeId}/prepare`}
            variant="secondary"
          >
            ← Voltar
          </ShellButton>
          <ShellButton disabled={!canSend} onClick={openConfirmation}>
            Enviar envelope
          </ShellButton>
        </div>
      </section>

      {isConfirmationOpen ? (
        <SendConfirmationDialog
          deadlineDays={deadlineDays}
          errorMessage={sendPhase === "error" ? sendError : null}
          firstSignerName={
            firstStepNames.length > 1
              ? `${firstStepNames.slice(0, -1).join(", ")} e ${firstStepNames[firstStepNames.length - 1]}`
              : (firstSigner?.name ?? "Signatário 1")
          }
          firstStepSize={firstStepNames.length}
          isSending={sendPhase === "sending"}
          onCancel={closeConfirmation}
          onConfirm={handleConfirmSend}
          signatureType={
            record.signingProvider && signatureLevel !== "simple"
              ? describeSignatureLevel(
                  signatureLevel,
                  record.signingProvider.name,
                )
              : null
          }
          approverCount={
            activeRecord.signers.filter((signer) => signer.role === "approver")
              .length
          }
          signerCount={
            activeRecord.signers.filter((signer) => signer.role !== "approver")
              .length
          }
          title={activeRecord.title}
        />
      ) : null}
    </div>
  );
}

type SendConfirmationDialogProps = {
  /** Approvers in the signing order, who approve or reject. */
  approverCount: number;
  deadlineDays: number;
  errorMessage: string | null;
  firstSignerName: string;
  /** How many signers are invited at once when it is sent. */
  firstStepSize: number;
  isSending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  /** Set when signers sign through the install's signing provider. */
  signatureType: string | null;
  /** Signers in the signing order, not counting approvers. */
  signerCount: number;
  title: string;
};

/** "1 signer", "2 signers and 1 approver" and so on. */
function describeSigningOrderPeople(
  signerCount: number,
  approverCount: number,
): string {
  const signers = `${signerCount} ${signerCount === 1 ? "signatário" : "signatários"}`;

  return approverCount > 0
    ? `${signers} e ${approverCount} ${approverCount === 1 ? "aprovador" : "aprovadores"}`
    : signers;
}

function SendConfirmationDialog({
  approverCount,
  deadlineDays,
  errorMessage,
  firstSignerName,
  firstStepSize,
  isSending,
  onCancel,
  onConfirm,
  signatureType,
  signerCount,
  title,
}: SendConfirmationDialogProps) {
  const [isPermittedUseConfirmed, setIsPermittedUseConfirmed] = useState(false);
  const peopleCount = signerCount + approverCount;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isSending) {
          onCancel();
        }
      }}
    >
      <DialogContent className="max-w-md sm:p-8" showCloseButton={false}>
        <div className="space-y-4">
          <DialogHeader className="space-y-3">
            <DialogTitle>Enviar este envelope?</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-3 text-sm leading-6 text-(--secondary)">
                <p>
                  &quot;{title}&quot; será enviado para{" "}
                  {describeSigningOrderPeople(signerCount, approverCount)}.{" "}
                  {peopleCount === 1
                    ? `${firstSignerName} será notificado imediatamente.`
                    : firstStepSize > 1
                      ? `${firstSignerName} serão notificados imediatamente, para ${approverCount > 0 ? "agir" : "assinar"} ao mesmo tempo.`
                      : approverCount > 0
                        ? `A primeira pessoa (${firstSignerName}) será notificada imediatamente.`
                        : `O primeiro signatário (${firstSignerName}) será notificado imediatamente.`}{" "}
                  A solicitação expira em {deadlineDays} dias.
                </p>
                {signatureType ? (
                  <p>
                    Tipo de assinatura: {signatureType}. Não pode ser alterado
                    após o envio do envelope.
                  </p>
                ) : null}
              </div>
            </DialogDescription>
          </DialogHeader>

          <label className="well block px-4 py-4">
            <span className="flex items-start gap-3">
              <Checkbox
                autoFocus
                checked={isPermittedUseConfirmed}
                className="mt-1"
                disabled={isSending}
                onCheckedChange={(checked) =>
                  setIsPermittedUseConfirmed(checked === true)
                }
              />
              <span className="text-sm leading-6 text-(--secondary)">
                Ao enviar, você confirma que este documento é um acordo
                comercial comum e não um testamento, ordem judicial, divulgação
                legal obrigatória ao consumidor ou outro{" "}
                <a
                  className="font-semibold text-(--accent-ink) underline decoration-[rgb(var(--accent-rgb)/0.35)] underline-offset-4"
                  href={PERMITTED_USE_PATH}
                  rel="noreferrer"
                  target="_blank"
                >
                  documento que não pode ser assinado eletronicamente
                </a>
                .
              </span>
            </span>
          </label>

          {errorMessage ? (
            <div className="notice notice-danger" role="alert">
              <p>{errorMessage}</p>
            </div>
          ) : null}

          <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
            <ShellButton
              disabled={isSending}
              onClick={onCancel}
              variant="secondary"
            >
              Cancelar
            </ShellButton>
            <ShellButton
              disabled={!isPermittedUseConfirmed}
              loading={isSending}
              onClick={onConfirm}
            >
              {isSending ? "Enviando..." : "Enviar agora"}
            </ShellButton>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function formatSignerFieldSummary(fields: readonly ReviewFieldSummaryLabel[]) {
  const fieldCount = fields.length;

  if (fieldCount === 0) {
    return "Nenhum campo posicionado ainda (0 campos)";
  }

  return `(${fieldCount} ${fieldCount === 1 ? "campo" : "campos"})`;
}
