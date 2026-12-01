"use client";

import {
  CheckCircle2Icon,
  DownloadIcon,
  MapPinIcon,
  PaperclipIcon,
  UploadIcon,
} from "lucide-react";
import Image from "next/image";
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  PdfPageCanvas,
  type PdfPageRenderState,
} from "@/components/envelopes/pdf-page-canvas";
import { Brand } from "@/components/layout/brand";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
} from "@/components/layout/nav-items";
import { PublicLegalFooter } from "@/components/layout/public-legal-links";
import { formatBrazilDate } from "@/lib/format-date";
import {
  beginDocumentPanGesture,
  clampDocumentZoomLevel,
  DEFAULT_DOCUMENT_ZOOM_LEVEL,
  DocumentZoomControls,
  endDocumentPanGesture,
  moveDocumentPanGesture,
  type DocumentPanGesture,
  DOCUMENT_ZOOM_STEP,
} from "@/components/shared/document-viewport";
import { FieldShell, ShellButton } from "@/components/shared/form-shell";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  SignatureModeTabs,
  type SignatureModeTabsPrimitives,
} from "@/components/signing/signature-mode-tabs";
import { SigningStateScreen } from "@/components/signing/signing-state-screen";
import {
  type SigningCurrentField,
  type SigningPayload,
  type SigningVisibleField,
} from "@/lib/schemas/signing";
import { type SigningSubmission } from "@/lib/schemas/field";
import {
  countAnswerableFields,
  isNumberEntry,
  NUMBER_ENTRY_MESSAGE,
} from "@/lib/field-choices";
import { getInitials } from "@/lib/initials";
import { truncateToWholeCharacters } from "@/lib/text-truncate";
import { postToEmbedParent } from "./embed-parent-message";

const typedSignatureFont =
  '"Snell Roundhand", "Brush Script MT", "Segoe Script", cursive';

type SignatureEntry = {
  imageDataUrl?: string | null;
  inputMethod: "drawn" | "typed";
  value: string;
};

type SignatureModalState = {
  fieldId: string;
  mode: "drawn" | "typed";
  type: "initials" | "signature";
};

type ReusableSignatureEntries = Record<
  SignatureModalState["type"],
  SignatureEntry | null
>;

type PositionedSigningField = {
  height: string;
  left: string;
  top: string;
  width: string;
};

const defaultSubmitErrorMessage =
  "Não foi possível concluir a assinatura agora. Recarregue a página ou solicite um novo link de assinatura ao remetente.";
const defaultDeclineErrorMessage =
  "Não foi possível registrar sua recusa agora. Recarregue a página ou solicite um novo link de assinatura ao remetente.";
/** What a signer sees once their decline is recorded. */
export const declinedConfirmation = {
  description:
    "Sua recusa foi registrada. Nenhuma ação adicional é necessária e este link não abre mais o documento.",
  title: "Você recusou assinar",
};
/** What an approver sees once their rejection is recorded. */
export const rejectedConfirmation = {
  description:
    "Sua rejeição foi registrada e o remetente foi informado. Nenhuma ação adicional é necessária e este link não abre mais o documento.",
  title: "Você rejeitou este documento",
};
const compactFieldHeightThreshold = 0.045;
const compactFieldWidthThreshold = 0.12;

function getSignerInitials(name: string): string {
  return getInitials(name, { max: 4 });
}

function getFieldFrame(field: SigningCurrentField | SigningVisibleField) {
  return {
    height: `${field.height * 100}%`,
    left: `${field.x * 100}%`,
    top: `${field.y * 100}%`,
    width: `${field.width * 100}%`,
  } satisfies PositionedSigningField;
}

function shouldShowInlineFieldLabel(
  field: Pick<SigningCurrentField | SigningVisibleField, "height" | "width">,
) {
  return (
    field.width >= compactFieldWidthThreshold &&
    field.height >= compactFieldHeightThreshold
  );
}

function shouldShowInlineFieldValue(
  field: Pick<SigningCurrentField | SigningVisibleField, "height" | "width">,
) {
  return field.width >= 0.08 && field.height >= 0.03;
}

function getCanvasFieldLabel(
  field: Pick<SigningCurrentField | SigningVisibleField, "label" | "type">,
) {
  if (field.label?.trim()) {
    return field.label;
  }

  switch (field.type) {
    case "signature":
      return "Assinar";
    case "initials":
      return "Rubricar";
    case "date":
      return "Data";
    case "name":
      return "Nome";
    case "text":
      return "Texto";
    case "checkbox":
      return "Caixa de seleção";
    case "number":
      return "Número";
    case "dropdown":
      return "Escolher";
    case "radio":
      return "Opção";
    default:
      return "Campo";
  }
}

function getSignatureFieldType(
  field: Pick<SigningCurrentField, "type">,
): SignatureModalState["type"] | null {
  if (field.type === "initials" || field.type === "signature") {
    return field.type;
  }

  return null;
}

function getFieldLabel(
  field: Pick<SigningCurrentField, "label" | "type">,
): string {
  if (field.label?.trim()) {
    return field.label;
  }

  switch (field.type) {
    case "signature":
      return "Assine aqui";
    case "initials":
      return "Rubrique aqui";
    case "date":
      return "Data";
    case "name":
      return "Nome";
    case "text":
      return "Digite o texto";
    case "checkbox":
      return "Caixa de seleção";
    case "number":
      return "Digite um número";
    case "dropdown":
      return "Escolha uma opção";
    case "radio":
      return "Opção";
    default:
      return "Campo";
  }
}

/** The values the signer has entered so far, by field. */
type EnteredValues = {
  /** Checkboxes and radio buttons. */
  checkboxValues: Record<string, boolean>;
  signatureValues: Record<string, SignatureEntry>;
  /** Text, number and dropdown fields. */
  textValues: Record<string, string>;
};

/** The radio buttons that are answered together with this one. */
function getRadioGroup(
  field: SigningCurrentField,
  fields: readonly SigningCurrentField[],
) {
  return fields.filter(
    (other) =>
      other.type === "radio" &&
      (other.id === field.id ||
        (field.groupId !== undefined && other.groupId === field.groupId)),
  );
}

function withoutKey(record: Record<string, number>, key: string) {
  if (!(key in record)) {
    return record;
  }

  const next = { ...record };

  delete next[key];

  return next;
}

function describeTooLongAnswer(maxCharacters: number) {
  return `Esta resposta é longa demais para caber na caixa do documento. Reduza para ${maxCharacters} caracteres ou menos.`;
}

/** A number field holding something that is not a number. */
function hasInvalidNumber(
  field: SigningCurrentField,
  textValues: Record<string, string>,
) {
  const value = (textValues[field.id] ?? "").trim();

  return field.type === "number" && value.length > 0 && !isNumberEntry(value);
}

function getSummaryLabel(field: SigningCurrentField) {
  switch (field.type) {
    case "signature":
      return "Assinatura";
    case "initials":
      return "Rubrica";
    case "date":
      return "Data";
    case "name":
      return "Nome";
    case "text":
      return "Campo de texto";
    case "checkbox":
      return "Caixa de seleção";
    case "number":
      return "Número";
    case "dropdown":
      return "Lista suspensa";
    case "radio":
      return "Escolha";
    default:
      return "Campo";
  }
}

function isActionSummaryField(field: SigningCurrentField) {
  if (field.type === "signature" || field.type === "initials") {
    return true;
  }

  if (
    field.type === "text" ||
    field.type === "number" ||
    field.type === "dropdown"
  ) {
    return true;
  }

  if (field.type === "checkbox" || field.type === "radio") {
    return field.required;
  }

  return false;
}

function getCompletionValue(
  field: SigningCurrentField,
  fields: readonly SigningCurrentField[],
  {
    checkboxValues,
    localDateLabel,
    signatureValues,
    signerName,
    textValues,
  }: EnteredValues & { localDateLabel: string; signerName: string },
) {
  if (field.type === "signature" || field.type === "initials") {
    return signatureValues[field.id]?.value ?? "Toque para assinar";
  }

  if (field.type === "name") {
    return signerName;
  }

  if (field.type === "text") {
    return textValues[field.id]?.trim() || "Digite o texto";
  }

  if (field.type === "number") {
    return hasInvalidNumber(field, textValues)
      ? "Não é um número"
      : textValues[field.id]?.trim() || "Digite um número";
  }

  if (field.type === "dropdown") {
    return textValues[field.id]?.trim() || "Escolha uma opção";
  }

  if (field.type === "checkbox") {
    return checkboxValues[field.id] ? "Marcado" : "Opcional";
  }

  if (field.type === "radio") {
    const chosen = getRadioGroup(field, fields).find(
      (button) => checkboxValues[button.id],
    );

    return chosen ? getFieldLabel(chosen) : "Escolha uma opção";
  }

  return localDateLabel;
}

function isFieldComplete(
  field: SigningCurrentField,
  fields: readonly SigningCurrentField[],
  { checkboxValues, signatureValues, textValues }: EnteredValues,
) {
  if (field.type === "signature" || field.type === "initials") {
    return Boolean(signatureValues[field.id]?.value);
  }

  if (field.type === "number" && hasInvalidNumber(field, textValues)) {
    return false;
  }

  if (
    field.type === "text" ||
    field.type === "number" ||
    field.type === "dropdown"
  ) {
    if (!field.required) {
      return true;
    }

    return (textValues[field.id] ?? "").trim().length > 0;
  }

  if (field.type === "checkbox") {
    if (!field.required) {
      return true;
    }

    return Boolean(checkboxValues[field.id]);
  }

  if (field.type === "radio") {
    if (!field.required) {
      return true;
    }

    // One chosen button answers for the whole group.
    return getRadioGroup(field, fields).some(
      (button) => checkboxValues[button.id],
    );
  }

  return true;
}

function getVisibleFieldValue(field: SigningVisibleField) {
  if (field.type === "checkbox" || field.type === "radio") {
    return field.checked ? "Marcado" : "Desmarcado";
  }

  return field.value?.trim() || getFieldLabel(field);
}

function buildSigningSubmissionPayload(
  record: SigningPayload,
  { checkboxValues, signatureValues, textValues }: EnteredValues,
): SigningSubmission {
  const fields: SigningSubmission["fields"] = [];

  for (const field of record.currentSignerFields) {
    if (field.type === "signature" || field.type === "initials") {
      const entry = signatureValues[field.id];

      if (!entry) {
        continue;
      }

      if (entry.inputMethod === "drawn" && entry.imageDataUrl) {
        fields.push({
          fieldId: field.id,
          imageDataUrl: entry.imageDataUrl,
          inputMethod: "drawn",
          type: field.type,
        });
        continue;
      }

      fields.push({
        fieldId: field.id,
        inputMethod: "typed",
        type: field.type,
        value: entry.value,
      });
      continue;
    }

    if (
      field.type === "text" ||
      field.type === "number" ||
      field.type === "dropdown"
    ) {
      const value = textValues[field.id]?.trim();

      if (value) {
        fields.push({
          fieldId: field.id,
          type: field.type,
          value,
        });
      }

      continue;
    }

    if (field.type === "checkbox" || field.type === "radio") {
      fields.push({
        checked: Boolean(checkboxValues[field.id]),
        fieldId: field.id,
        type: field.type,
      });
    }
  }

  return {
    clientTimezoneOffsetMinutes: new Date().getTimezoneOffset(),
    fields,
  };
}

/** Why a signer came back from their signing provider without signing. */
export type ProviderSignatureProblem =
  "cancelled" | "expired" | "failed" | "name";

function describeProviderProblem(
  problem: ProviderSignatureProblem,
  providerName: string,
): string {
  switch (problem) {
    case "cancelled":
      return `Você não concluiu a assinatura em ${providerName}. Nada foi assinado, portanto você pode tentar novamente.`;
    case "expired":
      return "Sua sessão de assinatura anterior terminou antes de ser concluída. Nada foi assinado, portanto você pode tentar novamente.";
    case "name":
      return `O certificado usado para assinar em ${providerName} não está no nome para o qual este documento foi enviado. Nada foi assinado. Se o nome estiver incorreto, peça ao remetente para enviar o documento novamente com o nome do seu certificado.`;
    default:
      return `${providerName} não conseguiu concluir sua assinatura. Nada foi assinado. Tente novamente ou peça ajuda ao remetente.`;
  }
}

export function SigningLiveShell({
  embedOrigin = null,
  onComplete,
  record,
  signatureProblem = null,
}: {
  /** The site framing an embedded signing page, told when it is done. */
  embedOrigin?: string | null;
  /** Optional callback for In-Person mode instead of navigating to /done. */
  onComplete?: () => void;
  record: SigningPayload;
  signatureProblem?: ProviderSignatureProblem | null;
}) {
  const [hasDeclined, setHasDeclined] = useState(false);
  const [activePage, setActivePage] = useState(
    record.currentSignerFields[0]?.page ??
      record.visibleFields[0]?.page ??
      record.pages[0]?.pageNumber ??
      1,
  );
  const [checkboxValues, setCheckboxValues] = useState<Record<string, boolean>>(
    {},
  );
  const [consentedAt, setConsentedAt] = useState(record.consentedAt);
  const [isConsentChecked, setIsConsentChecked] = useState(false);
  const [isSavingConsent, setIsSavingConsent] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [declineError, setDeclineError] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [isDeclineDialogOpen, setIsDeclineDialogOpen] = useState(false);
  const [isDeclining, setIsDeclining] = useState(false);
  const [isFinishDialogOpen, setIsFinishDialogOpen] = useState(false);
  const [isDocumentPanning, setIsDocumentPanning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Part 11 envelopes: the signer's email address and password, given again
  // for this signature, and their confirmation of what it means.
  const [reauthEmail, setReauthEmail] = useState("");
  const [reauthPassword, setReauthPassword] = useState("");
  const [isMeaningConfirmed, setIsMeaningConfirmed] = useState(false);
  const part11 = record.part11 ?? null;
  // Signed with a certificate in the signer's own name: Finish goes to the
  // signing provider, which signs, then sends the signer back.
  const providerSignature = record.providerSignature ?? null;
  // An approver reviews the document and approves or rejects it. They have
  // no fields, and Finish and Decline become Approve and Reject.
  const isApprover = record.signer.role === "approver";
  const isReauthReady =
    part11 === null ||
    (isMeaningConfirmed &&
      reauthEmail.trim().length > 0 &&
      reauthPassword.length > 0);
  const [pdfRenderState, setPdfRenderState] =
    useState<PdfPageRenderState>("loading");
  const [signatureValues, setSignatureValues] = useState<
    Record<string, SignatureEntry>
  >({});
  const [reusableSignatureEntries, setReusableSignatureEntries] =
    useState<ReusableSignatureEntries>({
      initials: null,
      signature: null,
    });
  const [signatureModal, setSignatureModal] =
    useState<SignatureModalState | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [textValues, setTextValues] = useState<Record<string, string>>({});
  // Text answers too long for their box on the finished document, with how
  // many characters would fit. Checked on the server as the signer types,
  // with the fonts the document is drawn with.
  const [tooLongAnswers, setTooLongAnswers] = useState<Record<string, number>>(
    {},
  );
  const checkedAnswersRef = useRef<Record<string, string>>({});
  const latestTextValuesRef = useRef(textValues);
  const [drawnSignatureVersion, setDrawnSignatureVersion] = useState(0);
  const [zoomLevel, setZoomLevel] = useState(DEFAULT_DOCUMENT_ZOOM_LEVEL);
  const [geolocation, setGeolocation] = useState<{
    accuracy?: number | null;
    lat?: number | null;
    lng?: number | null;
    status: "granted" | "denied" | "unavailable" | "skipped";
  } | null>(null);
  const [isRequestingGeo, setIsRequestingGeo] = useState(false);
  const [attachments, setAttachments] = useState(
    () => record.attachments ?? [],
  );
  const [uploadingAttachmentId, setUploadingAttachmentId] = useState<
    string | null
  >(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [localDateLabel] = useState(() => formatBrazilDate(new Date()));
  const paperGridRef = useRef<HTMLDivElement | null>(null);
  const documentPanGestureRef = useRef<DocumentPanGesture | null>(null);

  const activePageRecord =
    record.pages.find((page) => page.pageNumber === activePage) ??
    record.pages[0];
  const pageCurrentFields = record.currentSignerFields.filter(
    (field) => field.page === activePage,
  );
  const pageVisibleFields = record.visibleFields.filter(
    (field) => field.page === activePage,
  );
  const enteredValues: EnteredValues = {
    checkboxValues,
    signatureValues,
    textValues,
  };
  // Nothing the signer enters is saved until Finish, so leaving or
  // reloading the page first would lose it. The browser asks before that
  // happens (issue #99). Finishing or declining leaves on purpose.
  const hasUnsubmittedEntries =
    !hasDeclined &&
    (Object.keys(signatureValues).length > 0 ||
      Object.values(textValues).some((value) => value.trim().length > 0) ||
      Object.values(checkboxValues).some(Boolean));
  const leavingOnPurposeRef = useRef(false);

  useEffect(() => {
    if (!hasUnsubmittedEntries) {
      return;
    }

    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      if (leavingOnPurposeRef.current) {
        return;
      }

      event.preventDefault();
      // Older browsers ask only when this is set.
      event.returnValue = " ";
    }

    // Coming back to this page with the browser's Back button (after a
    // signing provider's redirect, say) restores it as it was left, so the
    // signer is asked again before a later reload.
    function askAgainOnReturn(event: PageTransitionEvent) {
      if (event.persisted) {
        leavingOnPurposeRef.current = false;
      }
    }

    window.addEventListener("beforeunload", warnBeforeLeaving);
    window.addEventListener("pageshow", askAgainOnReturn);

    return () => {
      window.removeEventListener("beforeunload", warnBeforeLeaving);
      window.removeEventListener("pageshow", askAgainOnReturn);
    };
  }, [hasUnsubmittedEntries]);
  // A group of radio buttons is one question: it is listed and counted once.
  const seenRadioGroups = new Set<string>();
  const actionSummaryFields = record.currentSignerFields.filter((field) => {
    if (!isActionSummaryField(field)) {
      return false;
    }

    if (field.type !== "radio" || field.groupId === undefined) {
      return true;
    }

    if (seenRadioGroups.has(field.groupId)) {
      return false;
    }

    seenRadioGroups.add(field.groupId);

    return true;
  });
  const remainingFields = countAnswerableFields(
    record.currentSignerFields,
    (field) =>
      field.required &&
      !isFieldComplete(field, record.currentSignerFields, enteredValues),
  );
  // An optional number field may be left empty, but not filled with
  // something that is not a number.
  const invalidNumberCount = record.currentSignerFields.filter((field) =>
    hasInvalidNumber(field, textValues),
  ).length;
  const tooLongFields = record.currentSignerFields.filter(
    (field) => field.type === "text" && tooLongAnswers[field.id] !== undefined,
  );
  const hasMissingRequiredAttachment = attachments.some(
    (att) => att.required && att.uploadedAt === null,
  );
  const canFinish =
    remainingFields === 0 &&
    invalidNumberCount === 0 &&
    tooLongFields.length === 0 &&
    !hasMissingRequiredAttachment;
  const isInvalidEntry = (field: SigningCurrentField) =>
    hasInvalidNumber(field, textValues) ||
    (field.type === "text" && tooLongAnswers[field.id] !== undefined);
  const requiredFieldCount = countAnswerableFields(
    record.currentSignerFields,
    (field) => field.required,
  );
  const completionPercent =
    requiredFieldCount === 0
      ? 100
      : Math.round(
          ((requiredFieldCount - remainingFields) / requiredFieldCount) * 100,
        );
  const isDocumentReady = pdfRenderState === "ready";

  useEffect(() => {
    latestTextValuesRef.current = textValues;

    const changed = record.currentSignerFields.filter(
      (field) =>
        field.type === "text" &&
        (textValues[field.id] ?? "").trim() !==
          (checkedAnswersRef.current[field.id] ?? ""),
    );

    if (changed.length === 0) {
      return;
    }

    // After a pause in typing, not on every key.
    const timer = window.setTimeout(() => {
      for (const field of changed) {
        const value = (textValues[field.id] ?? "").trim();

        checkedAnswersRef.current[field.id] = value;

        if (!value) {
          setTooLongAnswers((current) => withoutKey(current, field.id));
          continue;
        }

        const isStillCurrent = () =>
          (latestTextValuesRef.current[field.id] ?? "").trim() === value;
        // A check that could not be made leaves no warning, so it never
        // keeps Finish off: signing makes the same check when they finish.
        // The answer is checked again the next time it changes.
        const giveUp = () => {
          if (checkedAnswersRef.current[field.id] === value) {
            delete checkedAnswersRef.current[field.id];
          }

          if (isStillCurrent()) {
            setTooLongAnswers((current) => withoutKey(current, field.id));
          }
        };

        void fetch(record.fieldFitUrl, {
          body: JSON.stringify({ fieldId: field.id, value }),
          headers: { "content-type": "application/json" },
          method: "POST",
        })
          .then(async (response) => {
            const payload = (await response.json().catch(() => null)) as {
              fits?: boolean;
              maxCharacters?: number;
            } | null;

            if (!response.ok || !payload) {
              giveUp();
              return;
            }

            // An answer changed since is checked again on its own.
            if (!isStillCurrent()) {
              return;
            }

            const maxCharacters =
              payload.fits === false &&
              typeof payload.maxCharacters === "number"
                ? payload.maxCharacters
                : null;

            setTooLongAnswers((current) =>
              maxCharacters === null
                ? withoutKey(current, field.id)
                : { ...current, [field.id]: maxCharacters },
            );

            // Opened before the answer was found too long: back to the
            // page, where the box and the panel say what to shorten.
            if (maxCharacters !== null) {
              setIsFinishDialogOpen(false);
            }
          })
          .catch(giveUp);
      }
    }, 400);

    return () => window.clearTimeout(timer);
  }, [record.currentSignerFields, record.fieldFitUrl, textValues]);

  function applyZoomLevel(nextZoomLevel: number) {
    if (nextZoomLevel <= DEFAULT_DOCUMENT_ZOOM_LEVEL) {
      setIsDocumentPanning(false);
      documentPanGestureRef.current = null;
    }

    setZoomLevel(nextZoomLevel);
  }

  function handleSignatureFieldClick(field: SigningCurrentField) {
    const fieldType = getSignatureFieldType(field);

    if (!fieldType) {
      return;
    }

    const existingFieldEntry = signatureValues[field.id];
    const reusableEntry = reusableSignatureEntries[fieldType];

    setDrawnSignatureVersion(0);
    setSubmitError(null);

    if (!existingFieldEntry && reusableEntry) {
      setSignatureValues((current) => ({
        ...current,
        [field.id]: reusableEntry,
      }));
      return;
    }

    setSignatureModal({
      fieldId: field.id,
      mode:
        existingFieldEntry?.inputMethod ??
        reusableEntry?.inputMethod ??
        "typed",
      type: fieldType,
    });
  }

  async function handleFinishSigning() {
    if (!canFinish || isSubmitting || !isReauthReady) {
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const geolocationPayload = record.requestGeolocation
        ? (geolocation ?? { status: "skipped" as const })
        : undefined;
      const response = await fetch(
        isApprover && record.approveUrl
          ? record.approveUrl
          : (providerSignature?.startUrl ?? record.submitUrl),
        {
          body: JSON.stringify(
            isApprover
              ? {
                  clientTimezoneOffsetMinutes: new Date().getTimezoneOffset(),
                  ...(geolocationPayload
                    ? { geolocation: geolocationPayload }
                    : {}),
                }
              : {
                  ...buildSigningSubmissionPayload(record, enteredValues),
                  ...(geolocationPayload
                    ? { geolocation: geolocationPayload }
                    : {}),
                  ...(part11
                    ? {
                        reauthentication: {
                          email: reauthEmail,
                          meaningConfirmed: true,
                          password: reauthPassword,
                        },
                      }
                    : {}),
                },
          ),
          headers: {
            "content-type": "application/json",
          },
          method: "POST",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        redirectPath?: string;
        redirectUrl?: string;
        state?: string;
      } | null;

      if (!response.ok) {
        if (payload?.state) {
          leavingOnPurposeRef.current = true;
          window.location.reload();
          return;
        }

        setSubmitError(payload?.error ?? defaultSubmitErrorMessage);
        setReauthPassword("");
        setIsSubmitting(false);
        return;
      }

      if (providerSignature && !isApprover) {
        if (!payload?.redirectUrl) {
          setSubmitError(defaultSubmitErrorMessage);
          setIsSubmitting(false);
          return;
        }

        leavingOnPurposeRef.current = true;
        window.location.assign(payload.redirectUrl);
        return;
      }

      const fallbackRedirectPath = `${window.location.pathname.replace(/\/$/, "")}/done?title=${encodeURIComponent(record.envelopeTitle)}`;

      if (embedOrigin) {
        postToEmbedParent(embedOrigin, {
          envelopeId: record.envelopeId,
          signerId: record.signer.id,
          type: "signudoc:signed",
        });
      }

      leavingOnPurposeRef.current = true;
      if (onComplete) {
        onComplete();
        return;
      }

      window.location.assign(payload?.redirectPath ?? fallbackRedirectPath);
    } catch {
      setSubmitError(defaultSubmitErrorMessage);
      setIsSubmitting(false);
    }
  }

  async function handleConsent() {
    setIsSavingConsent(true);
    setConsentError(null);

    try {
      const response = await fetch(record.consentUrl, {
        body: JSON.stringify({ disclosureVersion: record.disclosure.version }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        consentedAt?: number;
        error?: string;
      } | null;

      if (!response.ok || typeof payload?.consentedAt !== "number") {
        setConsentError(
          payload?.error ?? "Não foi possível salvar sua concordância agora.",
        );
        return;
      }

      setConsentedAt(payload.consentedAt);
    } catch {
      setConsentError("Não foi possível salvar sua concordância agora.");
    } finally {
      setIsSavingConsent(false);
    }
  }

  async function handleDeclineSigning() {
    if (isDeclining) {
      return;
    }

    setIsDeclining(true);
    setDeclineError(null);

    try {
      const response = await fetch(record.declineUrl, {
        body: JSON.stringify({
          reason: declineReason,
        }),
        headers: {
          "content-type": "application/json",
        },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        state?: string;
      } | null;

      if (!response.ok) {
        if (payload?.state) {
          leavingOnPurposeRef.current = true;
          window.location.reload();
          return;
        }

        setDeclineError(payload?.error ?? defaultDeclineErrorMessage);
        setIsDeclining(false);
        return;
      }

      if (embedOrigin) {
        postToEmbedParent(embedOrigin, {
          envelopeId: record.envelopeId,
          signerId: record.signer.id,
          type: "signudoc:declined",
        });
      }

      // Not a reload: a decline retires this link, so reloading would land
      // on "This link has expired" instead of saying the decline was
      // recorded (issue #55).
      setHasDeclined(true);
    } catch {
      setDeclineError(defaultDeclineErrorMessage);
      setIsDeclining(false);
    }
  }

  function beginDocumentPan(event: ReactPointerEvent<HTMLDivElement>) {
    documentPanGestureRef.current = beginDocumentPanGesture({
      event,
      scrollContainer: paperGridRef.current,
      shouldIgnoreTarget: (target) =>
        Boolean(target.closest("[data-signing-field='true']")),
      zoomLevel,
    });
  }

  function handleDocumentPanMove(event: ReactPointerEvent<HTMLDivElement>) {
    moveDocumentPanGesture({
      event,
      gesture: documentPanGestureRef.current,
      onPanStart: () => setIsDocumentPanning(true),
      scrollContainer: paperGridRef.current,
    });
  }

  function endDocumentPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (
      endDocumentPanGesture({
        event,
        gesture: documentPanGestureRef.current,
        onPanEnd: () => setIsDocumentPanning(false),
        scrollContainer: paperGridRef.current,
      })
    ) {
      documentPanGestureRef.current = null;
    }
  }

  if (hasDeclined) {
    const confirmation = isApprover
      ? rejectedConfirmation
      : declinedConfirmation;

    return (
      <SigningStateScreen
        description={confirmation.description}
        focusHeading
        title={confirmation.title}
      />
    );
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 bg-[rgba(243,244,248,0.88)] backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[1320px] items-center justify-between gap-4 px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-5">
            <Brand href="/" />
            <div className="hidden min-w-0 border-l border-(--border-strong) pl-5 sm:block">
              <p className="truncate text-sm font-bold text-(--fg)">
                {record.envelopeTitle}
              </p>
              <p className="mt-0.5 truncate text-[0.8125rem] text-(--tertiary)">
                De {record.senderName}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <a
              className="btn-quiet min-h-11 px-3 sm:px-4"
              download="document.pdf"
              href={`${record.documentUrl}?download=1`}
            >
              <DownloadIcon aria-hidden="true" className="size-4" />
              <span className="sr-only sm:not-sr-only">Baixar PDF</span>
            </a>
            <ShellButton
              className="min-h-11 px-4"
              disabled={isSubmitting || isDeclining}
              onClick={() => {
                setDeclineError(null);
                setIsDeclineDialogOpen(true);
              }}
              variant="secondary"
            >
              {isApprover ? "Rejeitar" : "Recusar"}
            </ShellButton>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1320px] flex-1 flex-col gap-5 px-4 pb-8 pt-1 sm:px-6">
        {isApprover ? (
          <div className="notice notice-accent" role="status">
            {record.senderName} solicita que você revise &ldquo;
            {record.envelopeTitle}&rdquo; e aprove ou rejeite o documento. Você
            não precisa preencher nada e nada seu será adicionado ao documento.
          </div>
        ) : null}
        {signatureProblem && providerSignature ? (
          <div className="notice notice-danger" role="alert">
            {describeProviderProblem(
              signatureProblem,
              providerSignature.providerName,
            )}
          </div>
        ) : null}
        <section className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="panel rounded-[1.25rem] px-4 py-3">
              <div className="flex flex-col gap-3 xl:grid xl:grid-cols-[1fr_auto_1fr] xl:items-center">
                <div className="flex justify-center xl:justify-start">
                  <DocumentZoomControls
                    onDecrease={() =>
                      applyZoomLevel(
                        clampDocumentZoomLevel(zoomLevel - DOCUMENT_ZOOM_STEP),
                      )
                    }
                    onIncrease={() =>
                      applyZoomLevel(
                        clampDocumentZoomLevel(zoomLevel + DOCUMENT_ZOOM_STEP),
                      )
                    }
                    onReset={() => applyZoomLevel(DEFAULT_DOCUMENT_ZOOM_LEVEL)}
                    zoomLevel={zoomLevel}
                  />
                </div>

                <div className="flex items-center justify-center gap-3">
                  <button
                    aria-label="Página anterior"
                    className="btn-quiet size-10 px-0"
                    disabled={activePage === 1}
                    onClick={() =>
                      setActivePage((page) => Math.max(1, page - 1))
                    }
                    type="button"
                  >
                    <ChevronLeftIcon className="size-4" />
                  </button>
                  <div className="min-w-[7.5rem] text-center">
                    <p className="sr-only">Página do documento</p>
                    <p className="text-sm font-bold text-(--fg)">
                      {`Página ${activePage} de ${record.pageCount}`}
                    </p>
                  </div>
                  <button
                    aria-label="Próxima página"
                    className="btn-quiet size-10 px-0"
                    disabled={activePage === record.pageCount}
                    onClick={() =>
                      setActivePage((page) =>
                        Math.min(record.pageCount, page + 1),
                      )
                    }
                    type="button"
                  >
                    <ChevronRightIcon className="size-4" />
                  </button>
                </div>

                <div className="flex justify-center xl:justify-end">
                  <SigningToolbarStatus
                    hasLockedFields={pageVisibleFields.length > 0}
                    pageHasNoFields={
                      isDocumentReady &&
                      pageCurrentFields.length === 0 &&
                      pageVisibleFields.length === 0
                    }
                    remainingFields={remainingFields}
                  />
                </div>
              </div>
            </div>

            {record.requestGeolocation ? (
              <div
                className="panel flex flex-col gap-3 rounded-2xl px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                role="status"
              >
                <div className="flex items-start gap-2.5">
                  <MapPinIcon
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-(--accent)"
                  />
                  <div className="text-sm leading-5">
                    {geolocation?.status === "granted" ? (
                      <p className="font-semibold text-(--success)">
                        Localização registrada para o certificado de auditoria.
                      </p>
                    ) : geolocation?.status === "skipped" ? (
                      <p className="text-(--secondary)">
                        Você optou por continuar sem compartilhar sua
                        localização. Pode prosseguir normalmente com a
                        assinatura.
                      </p>
                    ) : geolocation?.status === "denied" ? (
                      <p className="text-(--secondary)">
                        Permissão de localização não concedida. Você pode
                        prosseguir normalmente com a assinatura.
                      </p>
                    ) : geolocation?.status === "unavailable" ? (
                      <p className="text-(--secondary)">
                        Localização indisponível neste dispositivo. Você pode
                        prosseguir normalmente com a assinatura.
                      </p>
                    ) : (
                      <>
                        <p className="font-semibold text-(--fg)">
                          Localização opcional (GPS)
                        </p>
                        <p className="text-xs text-(--secondary)">
                          O remetente solicitou o registro opcional da sua
                          localização no certificado de auditoria. Você pode
                          permitir ou continuar sem localização.
                        </p>
                      </>
                    )}
                  </div>
                </div>

                {!geolocation ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      className="btn-quiet text-xs"
                      disabled={isRequestingGeo}
                      onClick={() => setGeolocation({ status: "skipped" })}
                      type="button"
                    >
                      Continuar sem localização
                    </button>
                    <button
                      className="btn-quiet bg-(--accent-soft) text-xs text-(--accent)"
                      disabled={isRequestingGeo}
                      onClick={() => {
                        if (
                          typeof navigator === "undefined" ||
                          !("geolocation" in navigator)
                        ) {
                          setGeolocation({ status: "unavailable" });
                          return;
                        }

                        setIsRequestingGeo(true);
                        navigator.geolocation.getCurrentPosition(
                          (position) => {
                            setGeolocation({
                              accuracy: position.coords.accuracy,
                              lat: position.coords.latitude,
                              lng: position.coords.longitude,
                              status: "granted",
                            });
                            setIsRequestingGeo(false);
                          },
                          (geoError) => {
                            setGeolocation({
                              status:
                                geoError.code === geoError.PERMISSION_DENIED
                                  ? "denied"
                                  : "unavailable",
                            });
                            setIsRequestingGeo(false);
                          },
                          {
                            enableHighAccuracy: true,
                            maximumAge: 60_000,
                            timeout: 10_000,
                          },
                        );
                      }}
                      type="button"
                    >
                      {isRequestingGeo
                        ? "Obtendo localização..."
                        : "Permitir localização"}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {attachments.length > 0 ? (
              <div className="panel space-y-3 rounded-2xl p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <PaperclipIcon
                      aria-hidden="true"
                      className="size-4 text-(--accent)"
                    />
                    <h2 className="text-sm font-extrabold text-(--fg)">
                      Documentos Solicitados
                    </h2>
                  </div>
                  {hasMissingRequiredAttachment ? (
                    <span className="pill pill-danger">
                      Envie os anexos obrigatórios para concluir
                    </span>
                  ) : (
                    <span className="pill pill-success">
                      Anexos obrigatórios enviados
                    </span>
                  )}
                </div>

                {attachmentError ? (
                  <p
                    className="notice notice-danger text-xs"
                    role="alert"
                  >
                    {attachmentError}
                  </p>
                ) : null}

                <ul className="space-y-2.5">
                  {attachments.map((att) => {
                    const isUploading = uploadingAttachmentId === att.id;
                    const isUploaded = att.uploadedAt !== null;

                    return (
                      <li
                        className="well flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                        key={att.id}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-(--fg)">
                              {att.label}
                            </p>
                            <span
                              className={`pill text-[0.7rem] ${
                                isUploaded
                                  ? "pill-success"
                                  : att.required
                                    ? "pill-danger"
                                    : "pill-neutral"
                              }`}
                            >
                              {isUploaded
                                ? "Enviado"
                                : att.required
                                  ? "Obrigatório"
                                  : "Opcional"}
                            </span>
                          </div>
                          {att.fileName ? (
                            <p className="flex items-center gap-1.5 truncate text-xs text-(--secondary)">
                              <CheckCircle2Icon
                                aria-hidden="true"
                                className="size-3.5 shrink-0 text-(--success)"
                              />
                              <span className="truncate">{att.fileName}</span>
                            </p>
                          ) : (
                            <p className="text-xs text-(--tertiary)">
                              PDF, JPG ou PNG (máx. 10 MB)
                            </p>
                          )}
                        </div>

                        <label className="btn-quiet inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-xs">
                          <UploadIcon aria-hidden="true" className="size-3.5" />
                          <span>
                            {isUploading
                              ? "Enviando..."
                              : isUploaded
                                ? "Substituir arquivo"
                                : "Enviar arquivo"}
                          </span>
                          <input
                            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                            className="sr-only"
                            disabled={isUploading || isSubmitting}
                            onChange={async (event) => {
                              const file = event.target.files?.[0];
                              event.target.value = "";
                              if (!file) return;

                              if (file.size > 10 * 1024 * 1024) {
                                setAttachmentError(
                                  "O anexo excede o limite máximo de 10 MB.",
                                );
                                return;
                              }

                              setUploadingAttachmentId(att.id);
                              setAttachmentError(null);

                              try {
                                const formData = new FormData();
                                formData.append("file", file);
                                const response = await fetch(att.uploadUrl, {
                                  body: formData,
                                  method: "POST",
                                });
                                const payload = (await response
                                  .json()
                                  .catch(() => null)) as {
                                  attachment?: {
                                    fileName: string | null;
                                    fileSize: number | null;
                                    mimeType: string | null;
                                    sha256Hash: string | null;
                                    uploadedAt: number | null;
                                  };
                                  error?: string;
                                } | null;

                                if (!response.ok || !payload?.attachment) {
                                  setAttachmentError(
                                    payload?.error ??
                                      "Não foi possível enviar o anexo.",
                                  );
                                  return;
                                }

                                setAttachments((current) =>
                                  current.map((entry) =>
                                    entry.id === att.id
                                      ? { ...entry, ...payload.attachment }
                                      : entry,
                                  ),
                                );
                              } catch {
                                setAttachmentError(
                                  "Não foi possível enviar o anexo agora.",
                                );
                              } finally {
                                setUploadingAttachmentId(null);
                              }
                            }}
                            type="file"
                          />
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            <div className="panel overflow-hidden rounded-[1.25rem]">
              <div
                className={`relative overflow-auto p-3 sm:p-6 ${
                  zoomLevel > DEFAULT_DOCUMENT_ZOOM_LEVEL
                    ? isDocumentPanning
                      ? "cursor-grabbing"
                      : "cursor-grab"
                    : ""
                }`}
                data-paper-grid
                onPointerCancel={endDocumentPan}
                onPointerDown={beginDocumentPan}
                onPointerMove={handleDocumentPanMove}
                onPointerUp={endDocumentPan}
                ref={paperGridRef}
              >
                <div
                  className={`mx-auto ${
                    zoomLevel > DEFAULT_DOCUMENT_ZOOM_LEVEL
                      ? "w-full"
                      : "flex justify-center"
                  }`}
                >
                  <div
                    className="relative overflow-hidden rounded-md bg-white shadow-[0_1px_2px_rgba(28,29,43,0.08),0_12px_32px_rgba(28,29,43,0.12)]"
                    style={{
                      backgroundColor: "#ffffff",
                      colorScheme: "light",
                      width: `${zoomLevel * 100}%`,
                    }}
                  >
                    <div
                      className="relative overflow-hidden bg-white"
                      data-field-viewport
                      style={{
                        aspectRatio: `${activePageRecord?.widthPt ?? 8.5} / ${activePageRecord?.heightPt ?? 11}`,
                        backgroundColor: "#ffffff",
                        colorScheme: "light",
                      }}
                    >
                      <PdfPageCanvas
                        documentUrl={record.documentUrl}
                        onRenderStateChange={setPdfRenderState}
                        pageNumber={activePage}
                      />

                      {isDocumentReady
                        ? pageVisibleFields.map((field) => (
                            <VisibleFieldStamp field={field} key={field.id} />
                          ))
                        : null}

                      {isDocumentReady
                        ? pageCurrentFields.map((field) => (
                            <CurrentSignerField
                              checkboxValue={Boolean(checkboxValues[field.id])}
                              field={field}
                              key={field.id}
                              localDateLabel={localDateLabel}
                              isInvalid={isInvalidEntry(field)}
                              tooLongMessage={
                                tooLongAnswers[field.id] !== undefined
                                  ? describeTooLongAnswer(
                                      tooLongAnswers[field.id]!,
                                    )
                                  : null
                              }
                              signerName={record.signer.name}
                              onCheckboxChange={(checked) => {
                                setSubmitError(null);
                                setCheckboxValues((current) => {
                                  const next = {
                                    ...current,
                                    [field.id]: checked,
                                  };

                                  // Choosing one radio button lets go of
                                  // the others in its group.
                                  if (field.type === "radio" && checked) {
                                    for (const button of getRadioGroup(
                                      field,
                                      record.currentSignerFields,
                                    )) {
                                      if (button.id !== field.id) {
                                        next[button.id] = false;
                                      }
                                    }
                                  }

                                  return next;
                                });
                              }}
                              onSignatureClick={() =>
                                handleSignatureFieldClick(field)
                              }
                              onTextChange={(value) => {
                                setSubmitError(null);
                                setTextValues((current) => ({
                                  ...current,
                                  [field.id]: value,
                                }));
                              }}
                              signatureEntry={signatureValues[field.id]}
                              textValue={textValues[field.id] ?? ""}
                            />
                          ))
                        : null}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <aside className="min-w-0 space-y-4 xl:sticky xl:top-[5.25rem] xl:self-start">
            <section className="panel rounded-[1.25rem] p-5">
              <p className="section-eyebrow">
                {isApprover ? "Aprovador" : "Signatário atual"}
              </p>
              <div className="mt-3 flex items-center gap-3">
                <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-(--accent-soft) text-[0.9375rem] font-bold text-(--accent-ink)">
                  {getSignerInitials(record.signer.name)}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[0.9375rem] font-bold text-(--fg)">
                    {record.signer.name}
                  </p>
                  <p className="truncate text-sm text-(--secondary)">
                    {record.signer.email}
                  </p>
                </div>
              </div>

              <div className="well mt-5 p-4" hidden={isApprover}>
                <p className="section-eyebrow">Pronto para concluir</p>
                <p className="mt-1.5 text-[0.9375rem] font-bold text-(--fg)">
                  {remainingFields === 0
                    ? "Todos os campos obrigatórios preenchidos"
                    : `${remainingFields} ${remainingFields === 1 ? "campo obrigatório restante" : "campos obrigatórios restantes"}`}
                </p>
                {invalidNumberCount > 0 ? (
                  <p
                    className="mt-1.5 text-[0.8125rem] font-semibold leading-5 text-(--danger)"
                    role="alert"
                  >
                    Um campo numérico marcado em vermelho não contém um número.{" "}
                    {NUMBER_ENTRY_MESSAGE}
                  </p>
                ) : null}
                {tooLongFields.map((field) => (
                  <p
                    className="mt-1.5 text-[0.8125rem] font-semibold leading-5 text-(--danger)"
                    key={field.id}
                    role="alert"
                  >
                    Uma caixa de texto na página {field.page} está cheia: reduza
                    sua resposta para {tooLongAnswers[field.id]} caracteres ou
                    menos para que tudo caiba no documento.
                  </p>
                ))}
                <div
                  aria-hidden="true"
                  className="mt-3 h-2 overflow-hidden rounded-full bg-(--surface-strong)"
                >
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ${
                      remainingFields === 0 ? "bg-(--success)" : "bg-(--accent)"
                    }`}
                    style={{ width: `${completionPercent}%` }}
                  />
                </div>
                <p className="mt-3 text-[0.8125rem] leading-5 text-(--secondary)">
                  Os valores dos signatários anteriores permanecem visíveis, mas
                  bloqueados. Apenas os campos atribuídos a você são
                  interativos.
                </p>
              </div>

              <div className="mt-4">
                <ShellButton
                  className="w-full"
                  disabled={!canFinish || isDeclining || isSubmitting}
                  onClick={() => {
                    setSubmitError(null);
                    setIsFinishDialogOpen(true);
                  }}
                >
                  {isApprover ? "Aprovar" : "Concluir"}
                </ShellButton>
              </div>
            </section>

            <section
              className="panel rounded-[1.25rem] p-5"
              hidden={isApprover}
            >
              <div className="flex items-center justify-between gap-3">
                <p className="section-eyebrow">Campos atribuídos</p>
                <span className="pill pill-neutral">
                  {actionSummaryFields.length}
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {actionSummaryFields.map((field) => (
                  <FieldStatusRow
                    isComplete={isFieldComplete(
                      field,
                      record.currentSignerFields,
                      enteredValues,
                    )}
                    isInvalid={isInvalidEntry(field)}
                    key={field.id}
                    label={`${getSummaryLabel(field)} · Página ${field.page}`}
                    value={getCompletionValue(
                      field,
                      record.currentSignerFields,
                      {
                        ...enteredValues,
                        localDateLabel,
                        signerName: record.signer.name,
                      },
                    )}
                  />
                ))}
              </div>
            </section>
          </aside>
        </section>
      </main>

      <PublicLegalFooter />

      {signatureModal ? (
        <SignatureModal
          existingEntry={
            signatureValues[signatureModal.fieldId] ??
            reusableSignatureEntries[signatureModal.type] ??
            undefined
          }
          drawnSignatureVersion={drawnSignatureVersion}
          fieldType={signatureModal.type}
          onApply={(entry) => {
            setReusableSignatureEntries((current) => ({
              ...current,
              [signatureModal.type]: entry,
            }));
            setSignatureValues((current) => ({
              ...current,
              [signatureModal.fieldId]: entry,
            }));
            setSubmitError(null);
            setSignatureModal(null);
          }}
          onClearDrawnSignature={() =>
            setDrawnSignatureVersion((current) => current + 1)
          }
          onClose={() => setSignatureModal(null)}
          onModeChange={(mode) =>
            setSignatureModal((current) =>
              current
                ? {
                    ...current,
                    mode,
                  }
                : null,
            )
          }
          signatureMode={signatureModal.mode}
          signerName={record.signer.name}
        />
      ) : null}

      {isFinishDialogOpen ? (
        <DialogFrame
          description={
            isApprover
              ? `Você está aprovando "${record.envelopeTitle}" de ${record.senderName}.`
              : `Você está assinando "${record.envelopeTitle}" de ${record.senderName}.`
          }
          title={isApprover ? "Aprovar este documento?" : "Concluir assinatura?"}
          onClose={() => {
            if (isSubmitting) {
              return;
            }

            setIsFinishDialogOpen(false);
            setSubmitError(null);
          }}
        >
          {isApprover ? (
            <p className="text-sm leading-6 text-(--secondary)">
              Ao clicar em Aprovar, você confirma que revisou este documento e o
              aprova. Sua aprovação será registrada na trilha de auditoria e no
              certificado. Nenhuma assinatura será adicionada ao documento.
            </p>
          ) : providerSignature ? (
            <div className="grid gap-3 text-sm leading-6 text-(--secondary)">
              <p>
                Este documento solicita{" "}
                {providerSignature.level === "qualified"
                  ? "uma assinatura eletrônica qualificada"
                  : "uma assinatura eletrônica avançada"}
                , feita com um certificado em seu próprio nome.
              </p>
              <p>
                Em seguida, {providerSignature.providerName} solicitará que você
                confirme sua identidade e aprove a assinatura. Ao concluir, você
                retornará para cá. Ao continuar, você confirma que sua
                assinatura tem a intenção de ser juridicamente vinculante para
                este documento.
              </p>
            </div>
          ) : (
            <p className="text-sm leading-6 text-(--secondary)">
              Ao clicar em Concluir assinatura, você confirma que sua assinatura
              eletrônica tem a intenção de ser juridicamente vinculante para
              este documento.
            </p>
          )}
          {part11 ? (
            <div className="grid gap-4">
              <div className="well rounded-xl px-3.5 py-3">
                <p className="text-xs font-semibold text-(--tertiary)">
                  Significado da sua assinatura
                </p>
                <p className="mt-0.5 text-sm font-semibold text-(--fg)">
                  {part11.meaningLabel}: {part11.meaningStatement}
                </p>
              </div>
              <label className="flex items-start gap-3 text-sm leading-6 text-(--secondary)">
                <Checkbox
                  aria-label="Confirmo o significado da minha assinatura"
                  checked={isMeaningConfirmed}
                  className="mt-1"
                  disabled={isSubmitting}
                  onCheckedChange={(checked) =>
                    setIsMeaningConfirmed(checked === true)
                  }
                />
                <span>
                  Confirmo este significado. Meu nome, a data e hora e este
                  significado serão impressos junto à minha assinatura.
                </span>
              </label>
              <p className="text-sm leading-6 text-(--secondary)">
                Informe o e-mail e a senha da sua conta para assinar.
              </p>
              <FieldShell
                autoComplete="username"
                disabled={isSubmitting}
                label="Endereço de e-mail"
                name="reauth-email"
                onChange={(event) => setReauthEmail(event.target.value)}
                readOnly={false}
                type="email"
                value={reauthEmail}
              />
              <FieldShell
                autoComplete="current-password"
                disabled={isSubmitting}
                label="Senha"
                name="reauth-password"
                onChange={(event) => setReauthPassword(event.target.value)}
                readOnly={false}
                type="password"
                value={reauthPassword}
              />
            </div>
          ) : null}
          {submitError ? (
            <div className="notice notice-danger" role="alert">
              {submitError}
            </div>
          ) : null}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <ShellButton
              disabled={isDeclining || isSubmitting}
              onClick={() => {
                setIsFinishDialogOpen(false);
                setSubmitError(null);
              }}
              variant="secondary"
            >
              Voltar
            </ShellButton>
            <ShellButton
              disabled={!isReauthReady}
              loading={isSubmitting}
              onClick={handleFinishSigning}
            >
              {isApprover
                ? isSubmitting
                  ? "Aprovando..."
                  : "Aprovar"
                : providerSignature
                  ? isSubmitting
                    ? "Preparando..."
                    : `Continuar para ${providerSignature.providerName}`
                  : isSubmitting
                    ? "Concluindo..."
                    : "Concluir assinatura"}
            </ShellButton>
          </div>
        </DialogFrame>
      ) : null}

      {consentedAt === null && !isDeclineDialogOpen ? (
        <DialogFrame
          description={`${record.senderName} enviou "${record.envelopeTitle}" para você ${isApprover ? "revisar e aprovar" : "assinar"} eletronicamente.`}
          onClose={() => undefined}
          title={isApprover ? "Antes de aprovar" : "Antes de assinar"}
        >
          <div className="well max-h-[45vh] space-y-4 overflow-y-auto px-4 py-4 text-sm leading-6 text-(--secondary) sm:px-5">
            {record.disclosure.sections.map((section, index) => (
              <section key={`${index}-${section.heading}`}>
                {section.heading ? (
                  <h3 className="font-bold text-(--fg)">{section.heading}</h3>
                ) : null}
                <p
                  className={
                    section.heading
                      ? "mt-1 whitespace-pre-line"
                      : "whitespace-pre-line"
                  }
                >
                  {section.text}
                </p>
              </section>
            ))}
          </div>
          <label className="flex items-start gap-3 text-sm leading-6 text-(--fg)">
            <Checkbox
              aria-label="Concordo em usar registros e assinaturas eletrônicas"
              checked={isConsentChecked}
              className="mt-1"
              disabled={isSavingConsent}
              onCheckedChange={(checked) =>
                setIsConsentChecked(checked === true)
              }
            />
            <span>{record.disclosure.statement}</span>
          </label>
          {consentError ? (
            <div className="notice notice-danger" role="alert">
              {consentError}
            </div>
          ) : null}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <ShellButton
              disabled={isSavingConsent}
              onClick={() => {
                setDeclineError(null);
                setIsDeclineDialogOpen(true);
              }}
              variant="secondary"
            >
              {isApprover ? "Rejeitar" : "Recusar"}
            </ShellButton>
            <ShellButton
              disabled={!isConsentChecked}
              loading={isSavingConsent}
              onClick={handleConsent}
            >
              Concordar e continuar
            </ShellButton>
          </div>
        </DialogFrame>
      ) : null}

      {isDeclineDialogOpen ? (
        <DialogFrame
          description={`O remetente (${record.senderName}) será notificado de que você ${isApprover ? "rejeitou o documento" : "recusou assinar"}. Isso encerra o envelope para todos e não pode ser desfeito.`}
          title={isApprover ? "Rejeitar este documento?" : "Recusar assinatura?"}
          onClose={() => {
            if (isDeclining) {
              return;
            }

            setDeclineError(null);
            setIsDeclineDialogOpen(false);
          }}
        >
          <label className="grid gap-1.5">
            <span className="text-[0.8125rem] font-semibold text-(--secondary)">
              Motivo (opcional)
            </span>
            <Textarea
              autoFocus
              className="min-h-28"
              id="signing-decline-reason"
              name="signing-decline-reason"
              onChange={(event) => setDeclineReason(event.target.value)}
              placeholder="Gostaria de discutir alguns termos antes..."
              value={declineReason}
            />
          </label>
          {declineError ? (
            <div className="notice notice-danger" role="alert">
              {declineError}
            </div>
          ) : null}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <ShellButton
              disabled={isDeclining}
              onClick={() => {
                setDeclineError(null);
                setIsDeclineDialogOpen(false);
              }}
              variant="secondary"
            >
              Cancelar
            </ShellButton>
            <ShellButton
              loading={isDeclining}
              onClick={handleDeclineSigning}
              variant="danger"
            >
              {isApprover
                ? isDeclining
                  ? "Rejeitando..."
                  : "Rejeitar"
                : isDeclining
                  ? "Recusando..."
                  : "Recusar assinatura"}
            </ShellButton>
          </div>
        </DialogFrame>
      ) : null}
    </div>
  );
}

function SigningToolbarStatus({
  hasLockedFields,
  pageHasNoFields,
  remainingFields,
}: {
  hasLockedFields: boolean;
  pageHasNoFields: boolean;
  remainingFields: number;
}) {
  return (
    <div className="inline-flex min-h-10 items-center gap-2.5 rounded-full bg-(--surface) py-1.5 pl-2.5 pr-4">
      <span
        aria-hidden="true"
        className={`inline-flex size-6 items-center justify-center rounded-full ${
          remainingFields === 0
            ? "bg-(--success-soft) text-(--success)"
            : "bg-(--accent) text-white"
        }`}
      >
        {remainingFields === 0 ? (
          <svg
            aria-hidden="true"
            className="size-3.5"
            fill="none"
            viewBox="0 0 16 16"
          >
            <path
              d="M3.5 8.5 6.5 11.5 12.5 4.5"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
            />
          </svg>
        ) : (
          <span className="text-[11px] font-bold leading-none">
            {remainingFields}
          </span>
        )}
      </span>
      <div className="min-w-0">
        <p className="text-[0.8125rem] font-bold leading-tight text-(--fg)">
          {remainingFields === 0
            ? "Pronto para concluir"
            : `${remainingFields} ${remainingFields === 1 ? "obrigatório restante" : "obrigatórios restantes"}`}
        </p>
        <p className="text-xs leading-tight text-(--tertiary)">
          {pageHasNoFields
            ? "Nenhum campo nesta página"
            : hasLockedFields
              ? "Valores bloqueados visíveis"
              : "Visualização do signatário atual"}
        </p>
      </div>
    </div>
  );
}

function CurrentSignerField({
  checkboxValue,
  field,
  isInvalid,
  localDateLabel,
  onCheckboxChange,
  onSignatureClick,
  onTextChange,
  signatureEntry,
  signerName,
  textValue,
  tooLongMessage = null,
}: {
  checkboxValue: boolean;
  field: SigningCurrentField;
  /** True for a number field holding something that is not a number. */
  isInvalid: boolean;
  localDateLabel: string;
  onCheckboxChange: (checked: boolean) => void;
  onSignatureClick: () => void;
  onTextChange: (value: string) => void;
  signatureEntry?: SignatureEntry;
  /** What a name field shows: the name the sender gave this signer. */
  signerName: string;
  textValue: string;
  /** Set when a text answer is too long for its box on the document. */
  tooLongMessage?: string | null;
}) {
  const frame = getFieldFrame(field);
  const showInlineLabel = shouldShowInlineFieldLabel(field);
  const showInlineValue = shouldShowInlineFieldValue(field);

  if (field.type === "signature" || field.type === "initials") {
    return (
      <button
        aria-label={getSummaryLabel(field)}
        className={`absolute z-2 overflow-hidden rounded-[0.375rem] border-2 border-(--accent) text-(--accent-ink) transition ${
          signatureEntry?.value
            ? "bg-[rgb(var(--accent-rgb)/0.10)]"
            : "bg-[rgb(var(--accent-rgb)/0.07)] hover:bg-[rgb(var(--accent-rgb)/0.16)]"
        }`}
        data-signing-field="true"
        onClick={onSignatureClick}
        style={frame}
        type="button"
      >
        <span className="pointer-events-none flex h-full w-full items-center justify-center overflow-hidden px-1 text-center">
          {signatureEntry?.inputMethod === "drawn" &&
          signatureEntry.imageDataUrl ? (
            <span className="relative block h-full w-full">
              <Image
                alt={
                  field.type === "initials"
                    ? "Prévia da rubrica"
                    : "Prévia da assinatura"
                }
                className="object-contain p-1"
                fill
                src={signatureEntry.imageDataUrl}
                unoptimized
              />
            </span>
          ) : signatureEntry?.value && showInlineValue ? (
            <span
              className="block max-w-full truncate px-1 text-sm"
              style={{
                fontFamily:
                  signatureEntry.inputMethod === "typed"
                    ? typedSignatureFont
                    : undefined,
                fontSize:
                  signatureEntry.inputMethod === "typed"
                    ? "1.05rem"
                    : undefined,
              }}
            >
              {signatureEntry.value}
            </span>
          ) : showInlineLabel ? (
            <span className="block max-w-full truncate px-1 text-xs font-bold">
              {getCanvasFieldLabel(field)}
            </span>
          ) : null}
        </span>
      </button>
    );
  }

  // Filled in for the signer: the day they sign, or their name.
  if (field.type === "date" || field.type === "name") {
    return (
      <div
        className="absolute z-2 overflow-hidden rounded-[0.375rem] border border-(--border-strong) bg-white/92 text-sm text-(--fg)"
        data-signing-field="true"
        style={frame}
      >
        {showInlineValue ? (
          <p className="flex h-full items-center truncate px-2 text-[12px] font-semibold">
            {field.type === "date" ? localDateLabel : signerName}
          </p>
        ) : null}
      </div>
    );
  }

  if (field.type === "text") {
    return (
      <div
        className={`absolute z-2 overflow-hidden rounded-[0.375rem] border-2 focus-within:bg-white ${
          tooLongMessage
            ? "border-(--danger) bg-(--danger-soft)"
            : "border-(--accent) bg-[rgb(var(--accent-rgb)/0.07)]"
        }`}
        data-signing-field="true"
        style={frame}
        title={tooLongMessage ?? undefined}
      >
        <input
          aria-invalid={tooLongMessage ? true : undefined}
          aria-label={getFieldLabel(field)}
          className="h-full w-full border-none bg-transparent px-2 text-sm text-(--fg) outline-none placeholder:text-(--placeholder)"
          id={`signing-field-${field.id}`}
          name={`signing-field-${field.id}`}
          onChange={(event) => onTextChange(event.target.value)}
          placeholder={showInlineLabel ? getFieldLabel(field) : ""}
          value={textValue}
        />
      </div>
    );
  }

  if (field.type === "number") {
    return (
      <div
        className={`absolute z-2 overflow-hidden rounded-[0.375rem] border-2 focus-within:bg-white ${
          isInvalid
            ? "border-(--danger) bg-(--danger-soft)"
            : "border-(--accent) bg-[rgb(var(--accent-rgb)/0.07)]"
        }`}
        data-signing-field="true"
        style={frame}
        title={isInvalid ? NUMBER_ENTRY_MESSAGE : undefined}
      >
        <input
          aria-invalid={isInvalid ? true : undefined}
          aria-label={getFieldLabel(field)}
          autoComplete="off"
          className="h-full w-full border-none bg-transparent px-2 text-sm text-(--fg) outline-none placeholder:text-(--placeholder)"
          id={`signing-field-${field.id}`}
          inputMode="decimal"
          name={`signing-field-${field.id}`}
          onChange={(event) => onTextChange(event.target.value)}
          placeholder={showInlineLabel ? "Número" : ""}
          value={textValue}
        />
      </div>
    );
  }

  if (field.type === "dropdown") {
    return (
      <div
        className="absolute z-2 overflow-hidden rounded-[0.375rem] border-2 border-(--accent) bg-[rgb(var(--accent-rgb)/0.07)] focus-within:bg-white"
        data-signing-field="true"
        style={frame}
      >
        <select
          aria-label={getFieldLabel(field)}
          className={`h-full w-full cursor-pointer border-none bg-transparent bg-size-[0.75rem] bg-position-[right_0.25rem_center] pr-5 pl-1.5 text-sm outline-none ${
            textValue ? "text-(--fg)" : "text-(--secondary)"
          }`}
          id={`signing-field-${field.id}`}
          name={`signing-field-${field.id}`}
          onChange={(event) => onTextChange(event.target.value)}
          value={textValue}
        >
          <option value="">
            {field.required ? "Escolha uma opção" : "Sem resposta"}
          </option>
          {(field.options ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </div>
    );
  }

  if (field.type === "radio") {
    return (
      <button
        aria-checked={checkboxValue}
        aria-label={getFieldLabel(field)}
        className={`absolute z-2 flex items-center justify-center rounded-full border-2 border-(--accent) text-(--accent-ink) transition ${
          checkboxValue
            ? "bg-[rgb(var(--accent-rgb)/0.14)]"
            : "bg-white hover:bg-[rgb(var(--accent-rgb)/0.10)]"
        }`}
        data-signing-field="true"
        // An answer that is needed can be changed but not taken back; one
        // that is optional can be cleared by choosing it again.
        onClick={() => onCheckboxChange(field.required ? true : !checkboxValue)}
        role="radio"
        style={frame}
        type="button"
      >
        {checkboxValue ? (
          <span
            aria-hidden="true"
            className="block size-[52%] max-h-3 max-w-3 rounded-full bg-current"
          />
        ) : null}
      </button>
    );
  }

  return (
    <button
      aria-label={getFieldLabel(field)}
      aria-pressed={checkboxValue}
      className={`absolute z-2 flex items-center justify-center rounded-[0.25rem] border-2 border-(--accent) text-(--accent-ink) transition ${
        checkboxValue
          ? "bg-[rgb(var(--accent-rgb)/0.14)]"
          : "bg-white hover:bg-[rgb(var(--accent-rgb)/0.10)]"
      }`}
      data-signing-field="true"
      onClick={() => onCheckboxChange(!checkboxValue)}
      style={frame}
      type="button"
    >
      {checkboxValue ? (
        <svg
          aria-hidden="true"
          className="h-[68%] w-[68%] max-h-4 max-w-4 text-current"
          fill="none"
          viewBox="0 0 16 16"
        >
          <path
            d="M3.5 8.5 6.5 11.5 12.5 4.5"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
          />
        </svg>
      ) : null}
    </button>
  );
}

function VisibleFieldStamp({ field }: { field: SigningVisibleField }) {
  const frame = getFieldFrame(field);
  const showInlineLabel = shouldShowInlineFieldLabel(field);
  const showInlineValue = shouldShowInlineFieldValue(field);

  if (field.type === "radio") {
    return (
      <div
        className="pointer-events-none absolute z-1 flex items-center justify-center rounded-full border border-(--border-strong) bg-[rgba(28,29,43,0.03)]"
        data-signing-field="true"
        style={frame}
      >
        {field.checked ? (
          <span
            aria-hidden="true"
            className="block size-[52%] max-h-3 max-w-3 rounded-full bg-(--secondary)"
          />
        ) : null}
      </div>
    );
  }

  if (field.type === "checkbox") {
    return (
      <div
        className="pointer-events-none absolute z-1 flex items-center justify-center rounded-[0.25rem] border border-(--border-strong) bg-[rgba(28,29,43,0.03)]"
        data-signing-field="true"
        style={frame}
      >
        {field.checked ? (
          <svg
            aria-hidden="true"
            className="h-[68%] w-[68%] max-h-4 max-w-4 text-(--secondary)"
            fill="none"
            viewBox="0 0 16 16"
          >
            <path
              d="M3.5 8.5 6.5 11.5 12.5 4.5"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
            />
          </svg>
        ) : null}
      </div>
    );
  }

  if (
    (field.type === "signature" || field.type === "initials") &&
    field.imageDataUrl
  ) {
    return (
      <div
        className="pointer-events-none absolute z-1 overflow-hidden rounded-[0.375rem] border border-(--border-strong) bg-[rgba(28,29,43,0.03)]"
        data-signing-field="true"
        style={frame}
      >
        <Image
          alt={`${field.signerName} preencheu ${field.type === "initials" ? "rubrica" : "assinatura"}`}
          className="object-contain"
          fill
          src={field.imageDataUrl}
          unoptimized
        />
      </div>
    );
  }

  return (
    <div
      className="pointer-events-none absolute z-1 overflow-hidden rounded-[0.375rem] border border-(--border-strong) bg-[rgba(28,29,43,0.03)] text-(--secondary)"
      data-signing-field="true"
      style={frame}
    >
      <div className="flex h-full w-full items-center overflow-hidden px-1">
        {showInlineValue ? (
          <p
            className={`truncate ${
              showInlineLabel ? "text-[12px]" : "w-full text-center text-[11px]"
            } font-medium`}
            style={{
              fontFamily:
                field.inputMethod === "typed" &&
                (field.type === "signature" || field.type === "initials")
                  ? typedSignatureFont
                  : undefined,
              fontSize:
                field.inputMethod === "typed" &&
                (field.type === "signature" || field.type === "initials")
                  ? "1rem"
                  : undefined,
            }}
          >
            {getVisibleFieldValue(field)}
          </p>
        ) : showInlineLabel ? (
          <p className="w-full truncate text-center text-[11px] font-semibold text-(--tertiary)">
            {getCanvasFieldLabel(field)}
          </p>
        ) : null}
      </div>
    </div>
  );
}

const signatureModeTabsPrimitives: SignatureModeTabsPrimitives = {
  Content: TabsContent,
  List: TabsList,
  Root: Tabs,
  Trigger: TabsTrigger,
};

function SignatureModal({
  existingEntry,
  drawnSignatureVersion,
  fieldType,
  onApply,
  onClearDrawnSignature,
  onClose,
  onModeChange,
  signatureMode,
  signerName,
}: {
  existingEntry?: SignatureEntry;
  drawnSignatureVersion: number;
  fieldType: "initials" | "signature";
  onApply: (entry: SignatureEntry) => void;
  onClearDrawnSignature: () => void;
  onClose: () => void;
  onModeChange: (mode: "drawn" | "typed") => void;
  signatureMode: "drawn" | "typed";
  signerName: string;
}) {
  const [drawnSignatureDataUrl, setDrawnSignatureDataUrl] = useState<
    string | null
  >(
    existingEntry?.inputMethod === "drawn"
      ? (existingEntry.imageDataUrl ?? null)
      : null,
  );
  const [typedSignatureValue, setTypedSignatureValue] = useState(() => {
    if (existingEntry?.inputMethod === "typed" && existingEntry.value.trim()) {
      return existingEntry.value;
    }

    // The same whole-character cut as typing, so applying the default
    // submits what editing it would.
    return fieldType === "initials"
      ? truncateToWholeCharacters(getSignerInitials(signerName), 4)
      : signerName;
  });
  const drawPreviewMessage =
    drawnSignatureVersion === 0
      ? "Desenhe com o mouse ou o dedo"
      : `Área limpa ${drawnSignatureVersion} ${drawnSignatureVersion === 1 ? "vez" : "vezes"}`;
  const typedPlaceholder =
    fieldType === "initials" ? "Digite sua rubrica" : "Digite sua assinatura";
  const normalizedTypedSignatureValue = typedSignatureValue.trim();
  const canApply =
    signatureMode === "typed"
      ? normalizedTypedSignatureValue.length > 0
      : Boolean(drawnSignatureDataUrl);

  function handleTypedSignatureValueChange(value: string) {
    if (fieldType === "initials") {
      setTypedSignatureValue(truncateToWholeCharacters(value.toUpperCase(), 4));
      return;
    }

    setTypedSignatureValue(value);
  }

  return (
    <DialogFrame
      description="Ao assinar, você concorda que esta assinatura eletrônica tem equivalência jurídica à sua assinatura manuscrita."
      title={
        fieldType === "initials"
          ? "Adicionar sua rubrica"
          : "Adicionar sua assinatura"
      }
      onClose={onClose}
    >
      <SignatureModeTabs
        drawnLabel="Desenhar"
        drawnPanel={
          <>
            <SignatureDrawCanvas
              emptyMessage={drawPreviewMessage}
              // The canvas unmounts while the Type tab is shown, so it is seeded
              // from the drawing that Apply would use, never a stale one.
              initialDataUrl={drawnSignatureDataUrl}
              key={drawnSignatureVersion}
              onChange={setDrawnSignatureDataUrl}
            />
            <div className="mt-2 flex justify-end">
              <ShellButton
                className="min-h-10 px-4 text-sm"
                onClick={() => {
                  setDrawnSignatureDataUrl(null);
                  onClearDrawnSignature();
                }}
                variant="ghost"
              >
                Limpar
              </ShellButton>
            </div>
          </>
        }
        mode={signatureMode}
        onModeChange={onModeChange}
        primitives={signatureModeTabsPrimitives}
        typedLabel="Digitar"
        typedPanel={
          <>
            <label className="grid gap-1.5">
              <span className="text-[0.8125rem] font-semibold text-(--secondary)">
                {fieldType === "initials"
                  ? "Digitar rubrica"
                  : "Digitar assinatura"}
              </span>
              <input
                autoFocus
                className="field-input"
                id={`signature-modal-${fieldType}`}
                maxLength={fieldType === "initials" ? 4 : 80}
                name={`signature-modal-${fieldType}`}
                onChange={(event) =>
                  handleTypedSignatureValueChange(event.target.value)
                }
                placeholder={typedPlaceholder}
                value={typedSignatureValue}
              />
            </label>

            <div className="well px-6 py-8 text-center">
              <p
                className={`text-[40px] leading-none sm:text-[52px] ${
                  normalizedTypedSignatureValue
                    ? "text-(--fg)"
                    : "text-(--placeholder)"
                }`}
                style={{ fontFamily: typedSignatureFont }}
              >
                {normalizedTypedSignatureValue || typedPlaceholder}
              </p>
              <p className="mt-4 text-xs font-medium text-(--tertiary)">
                Renderizado em estilo de assinatura
              </p>
            </div>
          </>
        }
      />

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <ShellButton onClick={onClose} variant="secondary">
          Cancelar
        </ShellButton>
        <ShellButton
          disabled={!canApply}
          onClick={() =>
            onApply(
              signatureMode === "drawn"
                ? {
                    imageDataUrl: drawnSignatureDataUrl,
                    inputMethod: "drawn",
                    value:
                      fieldType === "initials"
                        ? "Rubrica desenhada"
                        : "Assinatura desenhada",
                  }
                : {
                    imageDataUrl: null,
                    inputMethod: "typed",
                    value: normalizedTypedSignatureValue,
                  },
            )
          }
        >
          {fieldType === "initials" ? "Aplicar rubrica" : "Aplicar assinatura"}
        </ShellButton>
      </div>
    </DialogFrame>
  );
}

function SignatureDrawCanvas({
  emptyMessage,
  initialDataUrl,
  onChange,
}: {
  emptyMessage: string;
  initialDataUrl?: string | null;
  onChange: (value: string | null) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const storedDataUrlRef = useRef<string | null>(initialDataUrl ?? null);
  const [hasSignature, setHasSignature] = useState(Boolean(initialDataUrl));

  useEffect(() => {
    const canvas = canvasRef.current;

    if (!canvas) {
      return;
    }

    const redrawStoredImage = () => {
      const context = canvas.getContext("2d");

      if (!context) {
        return;
      }

      context.clearRect(0, 0, canvas.width, canvas.height);

      if (!storedDataUrlRef.current) {
        return;
      }

      const image = new window.Image();

      image.onload = () => {
        context.drawImage(image, 0, 0, canvas.clientWidth, canvas.clientHeight);
      };
      image.src = storedDataUrlRef.current;
    };

    const resizeCanvas = () => {
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      const width = Math.max(canvas.offsetWidth, 1);
      const height = Math.max(canvas.offsetHeight, 1);

      canvas.width = Math.floor(width * ratio);
      canvas.height = Math.floor(height * ratio);
      const context = canvas.getContext("2d");

      if (!context) {
        return;
      }

      context.scale(ratio, ratio);
      context.lineCap = "round";
      context.lineJoin = "round";
      context.lineWidth = 2.2;
      context.strokeStyle = "#111111";
      redrawStoredImage();
    };

    resizeCanvas();
    setHasSignature(Boolean(storedDataUrlRef.current));
    window.addEventListener("resize", resizeCanvas);

    return () => {
      window.removeEventListener("resize", resizeCanvas);
    };
  }, [onChange]);

  function getCanvasPoint(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;

    if (!canvas) {
      return null;
    }

    const rect = canvas.getBoundingClientRect();

    if (rect.width === 0 || rect.height === 0) {
      return null;
    }

    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    return { x, y };
  }

  function commitDrawing() {
    const canvas = canvasRef.current;

    if (!canvas) {
      return;
    }

    const dataUrl = canvas.toDataURL("image/png");

    storedDataUrlRef.current = dataUrl;
    setHasSignature(true);
    onChange(dataUrl);
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const point = getCanvasPoint(event);

    if (!canvas || !context || !point) {
      return;
    }

    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    isDrawingRef.current = true;
    lastPointRef.current = point;
    context.beginPath();
    context.arc(point.x, point.y, 1.2, 0, Math.PI * 2);
    context.fillStyle = "#111111";
    context.fill();
    context.beginPath();
    context.moveTo(point.x, point.y);
    setHasSignature(true);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const point = getCanvasPoint(event);

    if (
      !isDrawingRef.current ||
      !canvas ||
      !context ||
      !point ||
      !lastPointRef.current
    ) {
      return;
    }

    event.preventDefault();
    context.beginPath();
    context.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    context.lineTo(point.x, point.y);
    context.stroke();
    lastPointRef.current = point;
    setHasSignature(true);
  }

  function handlePointerEnd(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;

    if (!isDrawingRef.current || !canvas) {
      return;
    }

    event.preventDefault();
    isDrawingRef.current = false;
    lastPointRef.current = null;
    canvas.releasePointerCapture(event.pointerId);
    commitDrawing();
  }

  return (
    <div className="relative overflow-hidden rounded-xl border-2 border-dashed border-(--border-strong) bg-white">
      <canvas
        aria-label="Área para desenhar assinatura"
        className="h-[220px] w-full touch-none"
        onPointerCancel={handlePointerEnd}
        onPointerDown={handlePointerDown}
        onPointerLeave={handlePointerEnd}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        ref={canvasRef}
      />
      {!hasSignature ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-(--tertiary)">
          {emptyMessage}
        </div>
      ) : null}
    </div>
  );
}

function DialogFrame({
  children,
  description,
  onClose,
  title,
}: {
  children: ReactNode;
  description: string;
  onClose: () => void;
  title: string;
}) {
  // These dialogs open from state, not from a Radix trigger, so on close
  // Radix has nowhere to send focus and it falls to the top of the page.
  // Remember what had focus when the dialog first rendered (before Radix
  // moves focus into it) and send focus back there, as a keyboard user
  // expects.
  const [returnFocusTarget] = useState(() =>
    typeof document === "undefined" ? null : document.activeElement,
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] max-w-[600px] overflow-y-auto p-0"
        onCloseAutoFocus={(event) => {
          if (
            returnFocusTarget instanceof HTMLElement &&
            returnFocusTarget !== document.body &&
            returnFocusTarget.isConnected
          ) {
            event.preventDefault();
            returnFocusTarget.focus();
          }
        }}
        showCloseButton={false}
      >
        <div>
          <DialogHeader className="space-y-2 px-6 pt-6 sm:px-8 sm:pt-8">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="space-y-5 px-6 pb-6 pt-5 sm:px-8 sm:pb-8">
            {children}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function FieldStatusRow({
  isComplete,
  isInvalid,
  label,
  value,
}: {
  isComplete: boolean;
  /** Filled in, but with something the field cannot take. */
  isInvalid: boolean;
  label: string;
  value: string;
}) {
  return (
    <div className="well flex items-center justify-between gap-3 rounded-xl px-3.5 py-3">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-(--tertiary)">{label}</p>
        <p className="mt-0.5 truncate text-sm font-semibold text-(--fg)">
          {value}
        </p>
      </div>
      <span
        className={`pill shrink-0 ${
          isInvalid
            ? "pill-danger"
            : isComplete
              ? "pill-success"
              : "pill-accent"
        }`}
      >
        {isInvalid ? "Corrigir" : isComplete ? "Preenchido" : "Obrigatório"}
      </span>
    </div>
  );
}
