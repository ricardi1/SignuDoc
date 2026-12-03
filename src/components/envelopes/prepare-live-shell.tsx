"use client";

import {
  CalendarIcon,
  CaseSensitiveIcon,
  CircleDotIcon,
  CopyPlusIcon,
  HashIcon,
  LayersIcon,
  RefreshCwIcon,
  SignatureIcon,
  SquareCheckIcon,
  SquareChevronDownIcon,
  TypeIcon,
  UserRoundIcon,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type PointerEvent as ReactPointerEvent,
  type MutableRefObject,
  type RefObject,
  type MouseEvent,
  type SetStateAction,
} from "react";

import { type PrepareEnvelopeData } from "@/lib/envelopes";
import { ReplicateFieldDialog } from "@/components/envelopes/ReplicateFieldDialog";
import {
  generateReplicatedFields,
  syncReplicaGroupGeometry,
  type PageDimension,
} from "@/lib/field-replication";
import {
  describeChoiceFieldProblem,
  findChoiceFieldProblem,
  labelTextToShow,
  MAX_FIELD_OPTIONS,
  MAX_FIELD_OPTION_LENGTH,
  MAX_RADIO_GROUP_BUTTONS,
  optionsTextToShow,
  parseOptionLines,
} from "@/lib/field-choices";
import { getInitials } from "@/lib/initials";
import {
  releaseStaleFocusForCanvas,
  shouldDeleteSelectedFieldOnKeydown,
} from "@/lib/prepare-shortcuts";
import { toWellFormedText } from "@/lib/whole-characters";
import {
  type FieldPlacement,
  type ReplaceFieldsResponse,
} from "@/lib/schemas/field";
import { CanvasShell } from "@/components/layout/canvas-shell";
import { Button } from "@/components/ui/button";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
} from "@/components/layout/nav-items";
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
import { getCachedDraftPdfBlob } from "@/lib/draft-pdf-cache";
import {
  moveFieldRect,
  placeFieldAtViewportPoint,
  resizeFieldRectFromHandle,
  type FieldResizeHandle,
} from "@/lib/utils/pdf-coords";
import { InteractivePlacedField } from "./interactive-placed-field";
import { PdfPageCanvas } from "./pdf-page-canvas";
import { getSignerPalette } from "./signer-palette";

type PrepareFieldType = FieldPlacement["type"];

type PrepareLiveShellProps = {
  envelopeId: string;
  initialState?: "error";
  record?: PrepareEnvelopeData;
};

type PrepareField = FieldPlacement & {
  id: string;
};

type LiveFieldSource = Array<{
  groupId?: string;
  height: number;
  id: string;
  label?: string;
  options?: string[];
  page: number;
  required: boolean;
  signerId: string;
  type: PrepareFieldType;
  width: number;
  x: number;
  y: number;
}>;

type PrepareShellSigner = {
  color: string;
  email: string;
  id: string;
  name: string;
  order: number;
  tint: string;
};

type FieldTool = {
  defaultHeight: number;
  defaultWidth: number;
  label: string;
  minHeight: number;
  minWidth: number;
  placeholderLabel: string;
  type: PrepareFieldType;
};

type SignerCardProps = {
  fieldCount: number;
  hasSignatureField: boolean;
  isActive: boolean;
  onSelect: () => void;
  signer: PrepareShellSigner;
};

type FieldToolButtonProps = {
  isActive: boolean;
  onSelect: () => void;
  tool: FieldTool;
};

type FieldEditorProps = {
  field: PrepareField;
  /** How many radio buttons share this field's group, itself included. */
  groupSize: number;
  onAddRadioButton: () => void;
  onDelete: () => void;
  onOpenReplicate: () => void;
  onRemoveReplicaGroup: () => void;
  onSetLabel: (label: string | undefined) => void;
  onSetOptions: (options: string[]) => void;
  onSetRequired: (required: boolean) => void;
  onSignerChange: (signerId: string) => void;
  onSyncReplicaGroup: () => void;
  pageCount: number;
  replicaGroupCount: number;
  signers: readonly PrepareShellSigner[];
};

type SaveState = "error" | "saved" | "saving";
type PersistFieldsResult = {
  ok: boolean;
  redirectPath: string | null;
};
const fieldTools: readonly FieldTool[] = [
  {
    defaultHeight: 0.07,
    defaultWidth: 0.24,
    label: "Assinatura",
    minHeight: 0.0045,
    minWidth: 0.006,
    placeholderLabel: "Assinar",
    type: "signature",
  },
  {
    defaultHeight: 0.055,
    defaultWidth: 0.14,
    label: "Rubrica",
    minHeight: 0.0045,
    minWidth: 0.006,
    placeholderLabel: "Rubrica",
    type: "initials",
  },
  {
    defaultHeight: 0.045,
    defaultWidth: 0.12,
    label: "Data",
    minHeight: 0.0045,
    minWidth: 0.006,
    placeholderLabel: "Data",
    type: "date",
  },
  {
    defaultHeight: 0.045,
    defaultWidth: 0.2,
    label: "Nome",
    minHeight: 0.0045,
    minWidth: 0.006,
    placeholderLabel: "Nome",
    type: "name",
  },
  {
    defaultHeight: 0.055,
    defaultWidth: 0.18,
    label: "Texto",
    minHeight: 0.0045,
    minWidth: 0.006,
    placeholderLabel: "Texto",
    type: "text",
  },
  {
    defaultHeight: 0.023,
    defaultWidth: 0.03,
    label: "Caixa de seleção",
    minHeight: 0.0045,
    minWidth: 0.006,
    placeholderLabel: "Caixa de seleção",
    type: "checkbox",
  },
  {
    defaultHeight: 0.045,
    defaultWidth: 0.16,
    label: "Número",
    minHeight: 0.0045,
    minWidth: 0.006,
    placeholderLabel: "Número",
    type: "number",
  },
  {
    defaultHeight: 0.045,
    defaultWidth: 0.22,
    label: "Lista suspensa",
    minHeight: 0.0045,
    minWidth: 0.006,
    placeholderLabel: "Lista suspensa",
    type: "dropdown",
  },
  {
    defaultHeight: 0.023,
    defaultWidth: 0.03,
    label: "Botão de opção",
    minHeight: 0.0045,
    minWidth: 0.006,
    placeholderLabel: "Botão de opção",
    type: "radio",
  },
] as const;

// Fields the sender may leave optional. A signature, initials, the date and
// the name are always needed.
function canBeOptional(type: PrepareFieldType) {
  return (
    type === "text" ||
    type === "checkbox" ||
    type === "number" ||
    type === "dropdown" ||
    type === "radio"
  );
}

/** The fields that change together with this one: its radio group, or itself. */
function isSameChoice(field: PrepareField, other: PrepareField) {
  return (
    field.id === other.id ||
    (field.type === "radio" &&
      other.type === "radio" &&
      field.groupId !== undefined &&
      field.groupId === other.groupId)
  );
}

/** An id for a radio group, or for a button added to one. */
function newLocalId() {
  return typeof window !== "undefined" &&
    "crypto" in window &&
    typeof window.crypto.randomUUID === "function"
    ? window.crypto.randomUUID()
    : `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const genericSubmitError = "Algo deu errado. Tente novamente.";
const autosaveDelayMs = 450;

function buildLiveSigners(
  signers: PrepareEnvelopeData["signers"],
): PrepareShellSigner[] {
  return (
    signers
      // Approvers approve or reject the document and have no fields.
      .filter((signer) => signer.role !== "approver")
      .sort((left, right) => left.order - right.order)
      .map((signer, index) => ({
        ...getSignerPalette(index),
        email: signer.email,
        id: signer.id,
        name: signer.name,
        order: signer.order,
      }))
  );
}

function buildLiveFields(
  fields: LiveFieldSource | PrepareEnvelopeData["fields"],
) {
  return fields.map((field, index) => ({
    groupId: field.groupId,
    height: field.height,
    id: field.id ?? `field-${index + 1}`,
    label: field.label,
    options: field.options ? [...field.options] : undefined,
    page: field.page,
    replicaGroupId:
      "replicaGroupId" in field ? field.replicaGroupId : undefined,
    required: field.required,
    signerId: field.signerId,
    type: field.type,
    width: field.width,
    x: field.x,
    y: field.y,
  }));
}

function getFieldTool(type: PrepareFieldType) {
  return fieldTools.find((tool) => tool.type === type) ?? fieldTools[0];
}

function roundNormalized(value: number) {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function clearSelectedFieldFromViewportClick(
  event: ReactPointerEvent<HTMLElement>,
  armedTool: PrepareFieldType | null,
  setSelectedFieldId: Dispatch<SetStateAction<string | null>>,
) {
  if (armedTool) {
    return;
  }

  const target = event.target;

  if (
    target instanceof HTMLElement &&
    target.closest("[data-placed-field='true']")
  ) {
    return;
  }

  setSelectedFieldId(null);
}

function buildFieldRequest(fields: readonly PrepareField[]) {
  return {
    fields: fields.map((field) => ({
      groupId: field.type === "radio" ? field.groupId : undefined,
      height: roundNormalized(field.height),
      id: field.id,
      label: field.label,
      options: field.type === "dropdown" ? (field.options ?? []) : undefined,
      page: field.page,
      replicaGroupId: field.replicaGroupId,
      required: field.required,
      signerId: field.signerId,
      type: field.type,
      width: roundNormalized(field.width),
      x: roundNormalized(field.x),
      y: roundNormalized(field.y),
    })),
  };
}

function serializeFieldRequest(fields: readonly PrepareField[]) {
  return JSON.stringify(buildFieldRequest(fields));
}

async function parseJsonResponse<T>(
  response: Response,
): Promise<{ data: T | null; error: string | null }> {
  const payload = (await response.json().catch(() => null)) as
    { error?: string } | T | null;

  if (!response.ok) {
    return {
      data: null,
      error:
        payload &&
        typeof payload === "object" &&
        "error" in payload &&
        typeof payload.error === "string"
          ? payload.error
          : genericSubmitError,
    };
  }

  return {
    data: payload as T | null,
    error: null,
  };
}

export function PrepareLiveShell({
  envelopeId,
  initialState,
  record,
}: PrepareLiveShellProps) {
  if (initialState === "error" || !record) {
    return <PrepareLiveShellError envelopeId={envelopeId} />;
  }

  if (buildLiveSigners(record.signers).length === 0) {
    return <PrepareLiveShellNoSigners envelopeId={envelopeId} />;
  }

  return <PrepareLiveShellContent envelopeId={envelopeId} record={record} />;
}

// Every recipient is an approver, who has no fields: there is nobody to
// prepare the document for until a signer is added.
function PrepareLiveShellNoSigners({ envelopeId }: { envelopeId: string }) {
  return (
    <CanvasShell
      backHref={`/envelopes/${envelopeId}/signers`}
      backLabel="Voltar"
      nextDisabled
      nextLabel="Próximo →"
      stepLabel="Etapa 3 de 4"
      title='"Documento"'
    >
      <div className="flex min-h-[calc(100vh-73px)] items-center justify-center p-4 sm:p-6 lg:p-8">
        <section className="panel w-full max-w-[520px] p-8 text-center sm:p-10">
          <h1 className="text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
            Adicione um signatário primeiro
          </h1>
          <p className="mt-2 text-sm leading-6 text-(--secondary)">
            Este documento tem apenas aprovadores, e aprovadores não possuem
            campos para posicionar.
          </p>
          <a
            className="mt-7 inline-block text-sm font-semibold text-(--accent)"
            href={`/envelopes/${envelopeId}/signers`}
          >
            Voltar para destinatários
          </a>
        </section>
      </div>
    </CanvasShell>
  );
}

function PrepareLiveShellError({ envelopeId }: { envelopeId: string }) {
  return (
    <CanvasShell
      backHref={`/envelopes/${envelopeId}/signers`}
      backLabel="Voltar"
      nextDisabled
      nextLabel="Próximo →"
      stepLabel="Etapa 3 de 4"
      title='"Documento"'
    >
      <div className="flex min-h-[calc(100vh-73px)] items-center justify-center p-4 sm:p-6 lg:p-8">
        <section className="panel w-full max-w-[520px] p-8 text-center sm:p-10">
          <div className="mx-auto inline-flex size-14 items-center justify-center rounded-2xl bg-(--danger-soft) text-lg font-extrabold text-(--danger)">
            !
          </div>
          <h1 className="mt-5 text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
            Não foi possível carregar este documento
          </h1>
          <p className="mt-2 text-sm leading-6 text-(--secondary)">
            Algo deu errado. Tente novamente.
          </p>
          <Button
            className="mt-7"
            onClick={() => window.location.reload()}
            type="button"
          >
            Tentar novamente
          </Button>
        </section>
      </div>
    </CanvasShell>
  );
}

function PrepareLiveShellContent({
  envelopeId,
  record,
}: {
  envelopeId: string;
  record: PrepareEnvelopeData;
}) {
  const signers = buildLiveSigners(record.signers);
  const initialFields = buildLiveFields(record.fields);
  const [activePage, setActivePage] = useState(1);
  const [selectedSignerId, setSelectedSignerId] = useState(
    signers[0]?.id ?? "",
  );
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [armedTool, setArmedTool] = useState<PrepareFieldType | null>(null);
  const [fields, setFields] = useState<PrepareField[]>(initialFields);
  const [replicateDialogOpen, setReplicateDialogOpen] = useState(false);
  const [isMobileToolsOpen, setIsMobileToolsOpen] = useState(false);
  const openMobileToolsRef = useRef<HTMLButtonElement>(null);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isContinuing, setIsContinuing] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [isFieldInteracting, setIsFieldInteracting] = useState(false);
  const [isDocumentPanning, setIsDocumentPanning] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(DEFAULT_DOCUMENT_ZOOM_LEVEL);
  const [preferredDocumentUrl, setPreferredDocumentUrl] = useState<
    string | null
  >(null);
  const autosaveTimeoutRef = useRef<number | null>(null);
  // The saves already asked for; the next one waits for them.
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const paperGridRef = useRef<HTMLDivElement | null>(null);
  const documentPanGestureRef = useRef<DocumentPanGesture | null>(null);
  const currentFieldsRef = useRef(fields);
  const lastSavedSignatureRef = useRef(serializeFieldRequest(initialFields));
  // The field list's revision this editor last saw. Each save sends it, so
  // the server refuses a save made against an older list instead of
  // letting it overwrite a newer one (a save still on its way from a page
  // the sender left, landing after one made when they came back).
  const fieldsRevisionRef = useRef(record.fieldsRevision);
  const fieldCounterRef = useRef(initialFields.length);
  const persistFieldsRef = useRef<
    (nextFields: readonly PrepareField[]) => Promise<PersistFieldsResult>
  >(async () => ({
    ok: false,
    redirectPath: null,
  }));

  currentFieldsRef.current = fields;

  const backHref = `/envelopes/${envelopeId}/signers`;

  const pageCount = record.pages.length;
  const pageFields = fields.filter((field) => field.page === activePage);
  const activePageRecord =
    record.pages.find((page) => page.pageNumber === activePage) ??
    record.pages[0];
  const selectedField =
    fields.find(
      (field) => field.id === selectedFieldId && field.page === activePage,
    ) ?? null;
  const selectedSigner =
    signers.find((signer) => signer.id === selectedSignerId) ?? signers[0];
  const missingSignatureSigner = signers.find(
    (signer) =>
      !fields.some(
        (field) => field.signerId === signer.id && field.type === "signature",
      ),
  );
  // A dropdown without choices, or a radio button on its own, can be saved
  // in a draft but not sent.
  const choiceProblem = findChoiceFieldProblem(fields);
  const choiceProblemMessage = choiceProblem
    ? describeChoiceFieldProblem(
        choiceProblem,
        signers.find((signer) => signer.id === choiceProblem.signerId)?.name ??
          "um signatário",
      )
    : null;
  const canContinue = missingSignatureSigner == null && choiceProblem == null;
  const selectedGroupSize = selectedField
    ? fields.filter((field) => isSameChoice(selectedField, field)).length
    : 0;
  const pageDimensionsMap = new Map<number, PageDimension>(
    record.pages.map((p) => [
      p.pageNumber,
      {
        heightPt: p.heightPt,
        pageNumber: p.pageNumber,
        widthPt: p.widthPt,
      },
    ]),
  );
  const selectedReplicaGroupCount = selectedField?.replicaGroupId
    ? fields.filter(
        (field) => field.replicaGroupId === selectedField.replicaGroupId,
      ).length
    : 0;
  const fieldEditorActions = selectedField
    ? {
        onAddRadioButton: () =>
          addRadioButton(selectedField.id, setFields, setSelectedFieldId),
        onDelete: () =>
          deleteField(selectedField.id, setFields, setSelectedFieldId),
        onOpenReplicate: () => setReplicateDialogOpen(true),
        onRemoveReplicaGroup: () => {
          const groupId = selectedField.replicaGroupId;
          if (!groupId) {
            return;
          }
          setFields((currentFields) =>
            currentFields.filter(
              (f) => f.id === selectedField.id || f.replicaGroupId !== groupId,
            ),
          );
        },
        onSetLabel: (label: string | undefined) =>
          updateField(selectedField.id, { label }, setFields),
        onSetOptions: (options: string[]) =>
          updateField(selectedField.id, { options }, setFields),
        onSetRequired: (required: boolean) =>
          setFieldRequired(selectedField.id, required, setFields),
        onSignerChange: (signerId: string) => {
          setSelectedSignerId(signerId);
          reassignField(selectedField.id, signerId, setFields);
        },
        onSyncReplicaGroup: () => {
          setFields((currentFields) =>
            syncReplicaGroupGeometry(
              currentFields,
              selectedField,
              pageDimensionsMap,
            ),
          );
        },
        pageCount,
        replicaGroupCount: selectedReplicaGroupCount,
      }
    : null;

  useEffect(() => {
    let isActive = true;
    let localDocumentUrl: string | null = null;

    setPreferredDocumentUrl(null);

    async function resolvePreferredDocumentUrl() {
      try {
        const cachedPdfBlob = await getCachedDraftPdfBlob(envelopeId);

        if (!isActive) {
          return;
        }

        if (cachedPdfBlob) {
          localDocumentUrl = URL.createObjectURL(cachedPdfBlob);
          setPreferredDocumentUrl(localDocumentUrl);
          return;
        }
      } catch (error) {
        console.error("Failed to restore the cached draft PDF preview.", error);
      }

      if (isActive) {
        setPreferredDocumentUrl(record.pdfUrl);
      }
    }

    void resolvePreferredDocumentUrl();

    return () => {
      isActive = false;

      if (localDocumentUrl) {
        URL.revokeObjectURL(localDocumentUrl);
      }
    };
  }, [envelopeId, record.pdfUrl]);

  useEffect(() => {
    // Leaving the page before the autosave ran would drop the last change.
    // Send it on the way out; keepalive lets the request finish after the
    // page has gone.
    function flushUnsavedFields() {
      if (autosaveTimeoutRef.current) {
        window.clearTimeout(autosaveTimeoutRef.current);
        autosaveTimeoutRef.current = null;
      }

      const unsaved = currentFieldsRef.current;

      if (serializeFieldRequest(unsaved) === lastSavedSignatureRef.current) {
        return;
      }

      const signature = serializeFieldRequest(unsaved);

      // After any save still on its way, so this one lands last, and in the
      // chain itself: a page the browser keeps and later shows again (Back
      // after leaving) picks up the revision this save made before it
      // saves again, instead of having its next save refused.
      saveChainRef.current = saveChainRef.current.then(async () => {
        try {
          const response = await fetch(`/api/envelopes/${envelopeId}/fields`, {
            body: JSON.stringify({
              ...buildFieldRequest(unsaved),
              expectedRevision: fieldsRevisionRef.current,
            }),
            headers: { "content-type": "application/json" },
            keepalive: true,
            method: "PUT",
          });

          if (!response.ok) {
            return;
          }

          const saved = (await response.json()) as ReplaceFieldsResponse;

          fieldsRevisionRef.current = saved.fieldsRevision;
          lastSavedSignatureRef.current = signature;

          // A page shown again from the browser's cache may have been
          // changed while this save was on its way, even back to the list
          // saved before it, which autosave would have skipped. Save what
          // is on screen so the server does not keep this older list.
          if (serializeFieldRequest(currentFieldsRef.current) !== signature) {
            void persistFieldsRef.current(currentFieldsRef.current);
          }
        } catch {
          // The page has gone, or the save did not arrive: nothing to do.
        }
      });
    }

    // A full page exit (closing the tab, reloading, typing an address)
    // never unmounts the editor, so it is caught here.
    window.addEventListener("pagehide", flushUnsavedFields);

    return () => {
      window.removeEventListener("pagehide", flushUnsavedFields);
      // A link inside the app (the header, say) unmounts it instead.
      flushUnsavedFields();
    };
  }, [envelopeId]);

  useEffect(() => {
    if (!selectedFieldId) {
      return;
    }

    const fieldId = selectedFieldId;

    function handleDeleteFieldKeydown(event: KeyboardEvent) {
      if (
        !shouldDeleteSelectedFieldOnKeydown({
          activeElement: document.activeElement,
          altKey: event.altKey,
          ctrlKey: event.ctrlKey,
          defaultPrevented: event.defaultPrevented,
          isComposing: event.isComposing,
          isDialogOpen: isMobileToolsOpen,
          isFieldInteracting,
          key: event.key,
          metaKey: event.metaKey,
          target: event.target,
        })
      ) {
        return;
      }

      event.preventDefault();
      deleteField(fieldId, setFields, setSelectedFieldId);
    }

    window.addEventListener("keydown", handleDeleteFieldKeydown);

    return () => {
      window.removeEventListener("keydown", handleDeleteFieldKeydown);
    };
  }, [isFieldInteracting, isMobileToolsOpen, selectedFieldId]);

  useEffect(() => {
    if (zoomLevel > DEFAULT_DOCUMENT_ZOOM_LEVEL) {
      return;
    }

    setIsDocumentPanning(false);
    documentPanGestureRef.current = null;
  }, [zoomLevel]);

  // Each save replaces the whole list, so saves go one at a time, in the
  // order they were asked for. Otherwise an older autosave still on its
  // way could land after a newer save (Back, Next) and undo it.
  function persistFields(
    nextFields: readonly PrepareField[],
  ): Promise<PersistFieldsResult> {
    const run = saveChainRef.current.then(() => sendFields(nextFields));

    saveChainRef.current = run.then(
      () => undefined,
      () => undefined,
    );

    return run;
  }

  async function sendFields(
    nextFields: readonly PrepareField[],
  ): Promise<PersistFieldsResult> {
    const requestedSignature = serializeFieldRequest(nextFields);

    setSaveError(null);
    setSaveState("saving");

    const response = await fetch(`/api/envelopes/${envelopeId}/fields`, {
      body: JSON.stringify({
        ...buildFieldRequest(nextFields),
        expectedRevision: fieldsRevisionRef.current,
      }),
      headers: {
        "content-type": "application/json",
      },
      method: "PUT",
    });
    const payload = await parseJsonResponse<ReplaceFieldsResponse>(response);

    if (payload.error) {
      setSaveError(payload.error);
      setSaveState("error");
      return {
        ok: false,
        redirectPath: null,
      };
    }

    // Saved, so the next save is made against this list.
    if (payload.data) {
      fieldsRevisionRef.current = payload.data.fieldsRevision;
    }

    if (
      serializeFieldRequest(currentFieldsRef.current) !== requestedSignature
    ) {
      return {
        ok: false,
        redirectPath: payload.data?.redirectPath ?? null,
      };
    }

    const savedFields = payload.data?.fields
      ? buildLiveFields(payload.data.fields)
      : [...nextFields];
    const savedSignature = serializeFieldRequest(savedFields);

    lastSavedSignatureRef.current = savedSignature;
    setFields(savedFields);
    setSaveState("saved");

    return {
      ok: true,
      redirectPath: payload.data?.redirectPath ?? null,
    };
  }

  persistFieldsRef.current = persistFields;

  useEffect(() => {
    const nextSignature = serializeFieldRequest(fields);

    if (nextSignature === lastSavedSignatureRef.current) {
      return;
    }

    if (isFieldInteracting) {
      return;
    }

    if (autosaveTimeoutRef.current) {
      window.clearTimeout(autosaveTimeoutRef.current);
    }

    autosaveTimeoutRef.current = window.setTimeout(() => {
      void persistFieldsRef.current(currentFieldsRef.current);
      autosaveTimeoutRef.current = null;
    }, autosaveDelayMs);

    setSaveState("saving");

    return () => {
      if (autosaveTimeoutRef.current) {
        window.clearTimeout(autosaveTimeoutRef.current);
        autosaveTimeoutRef.current = null;
      }
    };
  }, [fields, isFieldInteracting]);

  async function handleContinue() {
    if (!canContinue || isContinuing) {
      return;
    }

    setIsContinuing(true);

    try {
      const currentSignature = serializeFieldRequest(fields);
      let redirectPath = `/envelopes/${envelopeId}/review`;

      if (currentSignature !== lastSavedSignatureRef.current) {
        const saveResult = await persistFields(fields);

        if (!saveResult.ok) {
          return;
        }

        redirectPath = saveResult.redirectPath ?? redirectPath;
      }

      window.location.assign(redirectPath);
    } finally {
      setIsContinuing(false);
    }
  }

  // Back saves a change the autosave has not sent yet, then goes. If the
  // save fails, the sender stays here with the error, so nothing they can
  // see on the page is lost.
  async function handleBack(event: MouseEvent<HTMLAnchorElement>) {
    // A click that opens Back in a new tab or window leaves this page open,
    // and its autosave still runs, so the browser handles it as usual.
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    if (
      serializeFieldRequest(currentFieldsRef.current) ===
      lastSavedSignatureRef.current
    ) {
      return;
    }

    event.preventDefault();

    if (isLeaving) {
      return;
    }

    setIsLeaving(true);

    if (autosaveTimeoutRef.current) {
      window.clearTimeout(autosaveTimeoutRef.current);
      autosaveTimeoutRef.current = null;
    }

    try {
      const saveResult = await persistFields(currentFieldsRef.current);

      if (saveResult.ok) {
        window.location.assign(backHref);
      }
    } catch {
      setSaveError("Não foi possível salvar suas alterações. Tente novamente.");
      setSaveState("error");
    } finally {
      setIsLeaving(false);
    }
  }

  function beginDocumentPan(event: ReactPointerEvent<HTMLDivElement>) {
    documentPanGestureRef.current = beginDocumentPanGesture({
      canStart: !armedTool,
      event,
      scrollContainer: paperGridRef.current,
      shouldIgnoreTarget: (target) =>
        Boolean(target.closest("[data-placed-field='true']")),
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

  return (
    <CanvasShell
      backHref={backHref}
      backLabel="Voltar"
      nextDisabled={!canContinue}
      nextLabel="Próximo →"
      nextLoading={isContinuing}
      onBack={(event) => void handleBack(event)}
      onNext={handleContinue}
      stepLabel="Etapa 3 de 4"
      title={`"${record.title}"`}
    >
      <div className="grid min-h-[calc(100vh-73px)] lg:grid-cols-[272px_minmax(0,1fr)_304px]">
        <aside className="hidden lg:block">
          <div className="sticky top-[4.5rem] flex max-h-[calc(100vh-4.5rem)] flex-col gap-4 overflow-y-auto py-5 pl-5">
            <section className="panel space-y-3 rounded-[1.25rem] p-4">
              <p className="section-eyebrow px-1">Campos</p>
              <div className="grid gap-2">
                {fieldTools.map((tool) => (
                  <FieldToolButton
                    isActive={armedTool === tool.type}
                    key={tool.type}
                    onSelect={() =>
                      handleToolSelect(
                        tool.type,
                        setArmedTool,
                        setSelectedFieldId,
                        setIsMobileToolsOpen,
                      )
                    }
                    tool={tool}
                  />
                ))}
              </div>
            </section>

            <section className="panel space-y-3 rounded-[1.25rem] p-4">
              <div className="flex items-center justify-between px-1">
                <p className="section-eyebrow">Signatários</p>
                <span className="text-xs font-medium text-(--tertiary)">
                  {fields.length === 1
                    ? "1 campo posicionado"
                    : `${String(fields.length)} campos posicionados`}
                </span>
              </div>
              <div className="space-y-2">
                {signers.map((signer) => {
                  const signerFields = fields.filter(
                    (field) => field.signerId === signer.id,
                  );

                  return (
                    <SignerCard
                      fieldCount={signerFields.length}
                      hasSignatureField={signerFields.some(
                        (field) => field.type === "signature",
                      )}
                      isActive={selectedSignerId === signer.id}
                      key={signer.id}
                      onSelect={() => setSelectedSignerId(signer.id)}
                      signer={signer}
                    />
                  );
                })}
              </div>
            </section>
          </div>
        </aside>

        <section className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
          <div className="panel rounded-[1.25rem] px-4 py-3">
            <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center">
              <div className="flex justify-center lg:justify-start">
                <DocumentZoomControls
                  onDecrease={() =>
                    setZoomLevel((currentZoom) =>
                      clampDocumentZoomLevel(currentZoom - DOCUMENT_ZOOM_STEP),
                    )
                  }
                  onIncrease={() =>
                    setZoomLevel((currentZoom) =>
                      clampDocumentZoomLevel(currentZoom + DOCUMENT_ZOOM_STEP),
                    )
                  }
                  onReset={() => setZoomLevel(DEFAULT_DOCUMENT_ZOOM_LEVEL)}
                  zoomLevel={zoomLevel}
                />
              </div>

              <div className="flex items-center justify-center gap-3">
                <button
                  aria-label="Página anterior"
                  className="btn-quiet size-10 px-0"
                  disabled={activePage === 1}
                  onClick={() =>
                    changePage(
                      activePage - 1,
                      pageCount,
                      setActivePage,
                      setSelectedFieldId,
                      setArmedTool,
                    )
                  }
                  type="button"
                >
                  <ChevronLeftIcon className="size-4" />
                </button>
                <div className="min-w-[7.5rem] text-center">
                  <p className="sr-only">Página do documento</p>
                  <p className="text-sm font-bold text-(--fg)">
                    {`Página ${activePage} de ${pageCount}`}
                  </p>
                </div>
                <button
                  aria-label="Próxima página"
                  className="btn-quiet size-10 px-0"
                  disabled={activePage === pageCount}
                  onClick={() =>
                    changePage(
                      activePage + 1,
                      pageCount,
                      setActivePage,
                      setSelectedFieldId,
                      setArmedTool,
                    )
                  }
                  type="button"
                >
                  <ChevronRightIcon className="size-4" />
                </button>
              </div>

              <div className="flex justify-center lg:justify-end">
                <SaveStatusIndicator
                  onRetrySave={() =>
                    void persistFields(currentFieldsRef.current)
                  }
                  saveError={saveError}
                  saveState={saveState}
                />
              </div>
            </div>
          </div>

          <div className="panel rounded-[1.25rem] p-4 lg:hidden">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <label className="grid flex-1 gap-1.5">
                <span className="text-[0.8125rem] font-semibold text-(--secondary)">
                  Signatário selecionado
                </span>
                <select
                  aria-label="Signatário selecionado"
                  className="field-input"
                  onChange={(event) => setSelectedSignerId(event.target.value)}
                  value={selectedSignerId}
                >
                  {signers.map((signer) => (
                    <option key={signer.id} value={signer.id}>
                      {signer.name}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                className="min-h-12"
                onClick={() => setIsMobileToolsOpen(true)}
                ref={openMobileToolsRef}
                type="button"
                variant="secondary"
              >
                Abrir ferramentas de campo
              </Button>
            </div>
          </div>

          {/* Not a status region: the page has one, for "Saved". */}
          {choiceProblemMessage ? (
            <p aria-live="polite" className="notice notice-warning">
              {choiceProblemMessage}
            </p>
          ) : null}

          <div className="panel overflow-hidden rounded-[1.25rem]">
            <div
              className={`relative overflow-auto p-3 sm:p-6 ${
                zoomLevel > DEFAULT_DOCUMENT_ZOOM_LEVEL && !armedTool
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
                className={`mx-auto ${zoomLevel > DEFAULT_DOCUMENT_ZOOM_LEVEL ? "w-full" : "flex justify-center"}`}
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
                    onPointerDown={(event) =>
                      clearSelectedFieldFromViewportClick(
                        event,
                        armedTool,
                        setSelectedFieldId,
                      )
                    }
                    style={{
                      aspectRatio: `${activePageRecord.widthPt} / ${activePageRecord.heightPt}`,
                      backgroundColor: "#ffffff",
                      colorScheme: "light",
                    }}
                  >
                    <PdfPageCanvas
                      documentUrl={preferredDocumentUrl}
                      pageNumber={activePage}
                    />

                    {armedTool ? (
                      <button
                        aria-label={`Posicionar ${getFieldTool(armedTool).label} na página ${activePage}`}
                        className="absolute inset-0 z-10 cursor-copy bg-transparent"
                        onClick={(event) =>
                          placeField(
                            event,
                            activePage,
                            armedTool,
                            fieldCounterRef,
                            selectedSignerId,
                            setArmedTool,
                            setFields,
                            setSelectedFieldId,
                          )
                        }
                        type="button"
                      >
                        <span className="sr-only">
                          Posicionar {getFieldTool(armedTool).label} na página
                          do documento
                        </span>
                      </button>
                    ) : null}

                    {fields.length === 0 ? (
                      <div className="absolute inset-0 z-1 flex items-center justify-center px-6">
                        <div className="max-w-[300px] rounded-[1.25rem] border-2 border-dashed border-(--border-strong) bg-white/92 px-6 py-7 text-center">
                          <p className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
                            Nenhum campo posicionado ainda
                          </p>
                          <p className="mt-2 text-sm leading-6 text-(--secondary)">
                            Escolha um campo e clique na página para
                            posicioná-lo para o signatário selecionado.
                          </p>
                        </div>
                      </div>
                    ) : null}

                    {pageFields.map((field) => {
                      const signer =
                        signers.find((entry) => entry.id === field.signerId) ??
                        signers[0];

                      return (
                        <InteractivePlacedField
                          coordinateScale={1}
                          field={field}
                          isSelected={selectedField?.id === field.id}
                          key={field.id}
                          label={
                            field.type === "radio" && field.label
                              ? `Botão de opção: ${field.label}`
                              : getFieldTool(field.type).placeholderLabel
                          }
                          onInteractionChange={setIsFieldInteracting}
                          onMove={(deltaX, deltaY) =>
                            moveField(field.id, deltaX, deltaY, setFields)
                          }
                          onResize={(corner, deltaX, deltaY) =>
                            resizeField(
                              field.id,
                              corner,
                              deltaX,
                              deltaY,
                              setFields,
                            )
                          }
                          onSelect={() => {
                            setArmedTool(null);
                            setSelectedSignerId(field.signerId);
                            setSelectedFieldId(field.id);
                          }}
                          signer={signer}
                        />
                      );
                    })}

                    {armedTool ? (
                      <div className="pointer-events-none absolute inset-x-4 bottom-4 z-11 rounded-2xl bg-white/95 px-4 py-3 shadow-(--shadow-lift) ring-1 ring-[rgb(var(--accent-rgb)/0.18)] sm:inset-x-6 sm:bottom-6">
                        <p className="text-[0.8125rem] font-bold text-(--accent-ink)">
                          Pronto para posicionar
                        </p>
                        <p className="mt-1 text-sm text-(--secondary)">
                          Clique na página para posicionar{" "}
                          <span className="font-semibold text-(--fg)">
                            {getFieldTool(armedTool).label}
                          </span>{" "}
                          para{" "}
                          <span className="font-semibold text-(--fg)">
                            {selectedSigner.name}
                          </span>
                          .
                        </p>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {selectedField && fieldEditorActions ? (
            <div className="panel rounded-[1.25rem] p-4 lg:hidden">
              <FieldEditor
                {...fieldEditorActions}
                field={selectedField}
                groupSize={selectedGroupSize}
                key={selectedField.id}
                signers={signers}
              />
            </div>
          ) : null}

          <div className="grid gap-4 lg:hidden">
            <SelectedSignerPanel
              armedTool={armedTool}
              selectedSigner={selectedSigner}
            />
          </div>
        </section>

        <aside className="hidden lg:block">
          <div className="sticky top-[4.5rem] flex max-h-[calc(100vh-4.5rem)] flex-col gap-4 overflow-y-auto py-5 pr-5">
            <section className="panel space-y-3 rounded-[1.25rem] p-4">
              <p className="section-eyebrow px-1">Inspetor</p>
              <div>
                {selectedField && fieldEditorActions ? (
                  <FieldEditor
                    {...fieldEditorActions}
                    field={selectedField}
                    groupSize={selectedGroupSize}
                    key={selectedField.id}
                    signers={signers}
                  />
                ) : (
                  <EmptyFieldInspector
                    armedTool={armedTool}
                    selectedSigner={selectedSigner}
                  />
                )}
              </div>
            </section>

            <SelectedSignerPanel
              armedTool={armedTool}
              selectedSigner={selectedSigner}
            />
          </div>
        </aside>
      </div>

      {selectedField && pageCount > 1 ? (
        <ReplicateFieldDialog
          currentPage={selectedField.page}
          fieldLabel={getFieldTool(selectedField.type).label}
          onClose={() => setReplicateDialogOpen(false)}
          onConfirm={({ avoidDuplicates, targetPages }) => {
            setFields((currentFields) => {
              const source = currentFields.find(
                (f) => f.id === selectedField.id,
              );
              if (!source) {
                return currentFields;
              }
              const { createdFields, replicaGroupId } =
                generateReplicatedFields(
                  source,
                  targetPages,
                  pageDimensionsMap,
                  {
                    avoidDuplicates,
                    existingFields: currentFields,
                  },
                );
              if (createdFields.length === 0) {
                return currentFields;
              }
              return [
                ...currentFields.map((f) =>
                  f.id === source.id ? { ...f, replicaGroupId } : f,
                ),
                ...createdFields,
              ];
            });
          }}
          open={replicateDialogOpen}
          totalPages={pageCount}
        />
      ) : null}

      {isMobileToolsOpen ? (
        <MobileFieldToolsSheet
          armedTool={armedTool}
          onClose={() => setIsMobileToolsOpen(false)}
          onSelectTool={(tool) =>
            handleToolSelect(
              tool,
              setArmedTool,
              setSelectedFieldId,
              setIsMobileToolsOpen,
            )
          }
          returnFocusRef={openMobileToolsRef}
        />
      ) : null}
    </CanvasShell>
  );
}

const fieldToolIcons: Record<PrepareFieldType, LucideIcon> = {
  checkbox: SquareCheckIcon,
  date: CalendarIcon,
  dropdown: SquareChevronDownIcon,
  initials: CaseSensitiveIcon,
  name: UserRoundIcon,
  number: HashIcon,
  radio: CircleDotIcon,
  signature: SignatureIcon,
  text: TypeIcon,
};

type MobileFieldToolsSheetProps = {
  armedTool: PrepareFieldType | null;
  onClose: () => void;
  onSelectTool: (tool: PrepareFieldType) => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
};

/**
 * The phone-sized list of field tools, shown over the editor. It is a modal
 * dialog: focus moves into it when it opens, stays inside it while it is
 * open, and goes back to "Open field tools" when it closes. Escape closes it
 * like Done does, leaving the chosen tool as it was. It is never taller than
 * the screen: Done stays at the top and the tools scroll beneath it.
 */
function MobileFieldToolsSheet({
  armedTool,
  onClose,
  onSelectTool,
  returnFocusRef,
}: MobileFieldToolsSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const returnFocusTo = returnFocusRef.current;

    doneRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key !== "Tab" || !sheetRef.current) {
        return;
      }

      const focusable = Array.from(
        sheetRef.current.querySelectorAll<HTMLElement>(
          "button:not([disabled])",
        ),
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (!first || !last) {
        return;
      }

      const active = document.activeElement;
      const isInside = sheetRef.current.contains(active);

      if (event.shiftKey && (active === first || !isInside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !isInside)) {
        event.preventDefault();
        first.focus();
      }
    }

    // The sheet is hidden (lg:hidden) on the desktop layout but would stay
    // mounted, its listener still catching Tab and Escape. So it closes when
    // the window grows to that layout.
    const desktopLayout = window.matchMedia("(min-width: 64rem)");

    function handleLayoutChange(event: MediaQueryListEvent) {
      if (event.matches) {
        onCloseRef.current();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    desktopLayout.addEventListener("change", handleLayoutChange);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      desktopLayout.removeEventListener("change", handleLayoutChange);
      returnFocusTo?.focus();
    };
  }, [returnFocusRef]);

  return (
    <div className="fixed inset-0 z-40 lg:hidden">
      <button
        aria-label="Fechar ferramentas de campo"
        className="absolute inset-0 bg-[rgba(28,29,43,0.32)]"
        onClick={onClose}
        tabIndex={-1}
        type="button"
      />
      <div
        aria-label="Ferramentas de campo"
        aria-modal="true"
        className="absolute inset-x-0 bottom-0 flex max-h-[calc(100dvh-1rem)] flex-col rounded-t-[1.75rem] bg-white pt-5 shadow-[0_-24px_60px_rgba(28,29,43,0.18)]"
        ref={sheetRef}
        role="dialog"
      >
        <div className="shrink-0 px-4 pb-4">
          <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-(--surface-strong)" />
          <div className="flex items-center justify-between">
            <p className="section-eyebrow">Campos</p>
            <button
              className="min-h-11 px-2 text-sm font-bold text-(--accent-ink)"
              onClick={onClose}
              ref={doneRef}
              type="button"
            >
              Concluir
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div className="grid gap-2 sm:grid-cols-2">
            {fieldTools.map((tool) => (
              <FieldToolButton
                isActive={armedTool === tool.type}
                key={`mobile-${tool.type}`}
                onSelect={() => onSelectTool(tool.type)}
                tool={tool}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function FieldToolButton({ isActive, onSelect, tool }: FieldToolButtonProps) {
  const Icon = fieldToolIcons[tool.type];

  return (
    <button
      aria-label={tool.label}
      aria-pressed={isActive}
      className={`flex min-h-12 items-center gap-3 rounded-[0.875rem] px-2.5 text-left text-sm font-bold transition ${
        isActive
          ? "bg-(--accent) text-white shadow-(--shadow-sm)"
          : "bg-(--surface) text-(--fg) hover:bg-(--accent-softer) hover:text-(--accent-ink)"
      }`}
      onClick={onSelect}
      type="button"
    >
      <span
        aria-hidden="true"
        className={`inline-flex size-8 shrink-0 items-center justify-center rounded-[0.625rem] ${
          isActive ? "bg-white/20 text-white" : "bg-white text-(--accent)"
        }`}
      >
        <Icon className="size-4" strokeWidth={2.2} />
      </span>
      <span className="flex-1">{tool.label}</span>
      <span
        className={`pr-1.5 text-xs font-semibold ${
          isActive ? "text-white/85" : "text-(--tertiary)"
        }`}
      >
        {isActive ? "Posicionando" : "Posicionar"}
      </span>
    </button>
  );
}

function SignerCard({
  fieldCount,
  hasSignatureField,
  isActive,
  onSelect,
  signer,
}: SignerCardProps) {
  return (
    <button
      aria-pressed={isActive}
      className={`w-full rounded-[0.875rem] px-3 py-3 text-left transition ${
        isActive
          ? "bg-(--accent-softer) ring-2 ring-(--accent)"
          : "bg-(--surface) hover:bg-(--accent-softer)"
      }`}
      onClick={onSelect}
      type="button"
    >
      <div className="flex items-start gap-3">
        <span
          className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-[0.8125rem] font-bold"
          style={{
            backgroundColor: signer.tint,
            color: signer.color,
          }}
        >
          {getInitials(signer.name, { max: 4 })}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-(--fg)">
            {signer.name}
          </p>
          <p className="mt-0.5 text-xs text-(--secondary)">
            {fieldCount}{" "}
            {fieldCount === 1 ? "campo posicionado" : "campos posicionados"}
          </p>
          <p
            className={`mt-1.5 text-xs font-bold ${
              hasSignatureField ? "text-(--success)" : "text-(--danger)"
            }`}
          >
            {hasSignatureField ? "Assinatura pronta" : "Assinatura necessária"}
          </p>
        </div>
      </div>
    </button>
  );
}

function EmptyFieldInspector({
  armedTool,
  selectedSigner,
}: {
  armedTool: PrepareFieldType | null;
  selectedSigner: PrepareShellSigner;
}) {
  const activeTool = armedTool ? getFieldTool(armedTool) : null;

  return (
    <div className="well px-4 py-4">
      <p className="text-sm font-bold text-(--fg)">
        {activeTool
          ? `${activeTool.label} pronto para posicionar`
          : "Nenhum campo selecionado"}
      </p>
      <p className="mt-1.5 text-sm leading-6 text-(--secondary)">
        {activeTool
          ? `Clique no documento para posicionar ${activeTool.label.toLowerCase()} para ${selectedSigner.name}.`
          : "Selecione um campo na página para editar suas configurações ou escolha uma ferramenta de campo à esquerda para posicionar um novo."}
      </p>
    </div>
  );
}

function SelectedSignerPanel({
  armedTool,
  selectedSigner,
}: {
  armedTool: PrepareFieldType | null;
  selectedSigner: PrepareShellSigner;
}) {
  const activeTool = armedTool ? getFieldTool(armedTool) : null;

  return (
    <section className="panel space-y-3 rounded-[1.25rem] p-4">
      <p className="section-eyebrow px-1">Signatário selecionado</p>
      <div className="flex items-center gap-3 px-1">
        <span
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold"
          style={{
            backgroundColor: selectedSigner.tint,
            color: selectedSigner.color,
          }}
        >
          {getInitials(selectedSigner.name, { max: 4 })}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-(--fg)">
            {selectedSigner.name}
          </p>
          <p className="mt-0.5 text-[0.8125rem] text-(--secondary)">
            {activeTool
              ? `Posicionando ${activeTool.label.toLowerCase()}`
              : "Novos campos serão atribuídos aqui"}
          </p>
        </div>
      </div>
    </section>
  );
}

function SaveStatusIndicator({
  onRetrySave,
  saveError,
  saveState,
}: {
  onRetrySave: () => void;
  saveError: string | null;
  saveState: SaveState;
}) {
  const isError = saveState === "error" && saveError;
  const isSaving = saveState === "saving";

  return (
    <div
      aria-live="polite"
      className={`inline-flex min-h-10 items-center gap-2.5 rounded-full px-3.5 py-1.5 text-[0.8125rem] ${
        isError ? "bg-(--danger-soft)" : "bg-(--surface)"
      }`}
      role={isError ? "alert" : "status"}
    >
      <span
        aria-hidden="true"
        className={`inline-flex size-5 items-center justify-center rounded-full ${
          isError
            ? "bg-white text-(--danger)"
            : isSaving
              ? "text-(--secondary)"
              : "bg-(--success-soft) text-(--success)"
        }`}
      >
        {isError ? (
          <span className="text-[13px] font-bold leading-none">!</span>
        ) : isSaving ? (
          <span className="size-3.5 animate-spin rounded-full border-2 border-(--border-strong) border-t-(--accent)" />
        ) : (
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
        )}
      </span>
      <div className="min-w-0">
        <p className="font-bold text-(--fg)">
          {isError ? "Falha ao salvar" : isSaving ? "Salvando..." : "Salvo"}
        </p>
        {saveError ? (
          <p className="truncate text-xs text-(--danger)">{saveError}</p>
        ) : null}
      </div>
      {isError ? (
        <button
          className="btn-quiet btn-quiet-danger min-h-8 px-3 text-xs"
          onClick={onRetrySave}
          type="button"
        >
          Tentar novamente
        </button>
      ) : null}
    </div>
  );
}

function FieldEditor({
  field,
  groupSize,
  onAddRadioButton,
  onDelete,
  onOpenReplicate,
  onRemoveReplicaGroup,
  onSetLabel,
  onSetOptions,
  onSetRequired,
  onSignerChange,
  onSyncReplicaGroup,
  pageCount,
  replicaGroupCount,
  signers,
}: FieldEditorProps) {
  const tool = getFieldTool(field.type);
  const isOptionalField = canBeOptional(field.type);
  const [confirmRemoveCopies, setConfirmRemoveCopies] = useState(false);
  // What is being typed, kept as typed. The field itself holds the tidied
  // value, and saving hands that back; without a copy of its own the box
  // would lose a trailing space or an empty line in mid-thought. The editor
  // is keyed by field, so these start again for each one.
  const [labelDraft, setLabelDraft] = useState(field.label ?? "");
  const [optionsDraft, setOptionsDraft] = useState(
    (field.options ?? []).join("\n"),
  );
  const optionCount = field.options?.length ?? 0;
  // The editor is on the page twice, once for narrow screens and once in
  // the side panel, and only one of the two is typed in. What the other
  // holds goes stale, so each shows its own text only while that still
  // stands for the saved value. Otherwise, after the window changes width,
  // typing would put the stale text back over what was saved.
  const shownLabel = labelTextToShow(labelDraft, field.label);
  const shownOptions = optionsTextToShow(optionsDraft, field.options);
  // For the same reason its inputs cannot share fixed ids.
  const editorId = useId();
  const optionsId = `${editorId}-options`;
  const labelId = `${editorId}-label`;

  return (
    <section aria-label="Configurações do campo" role="region">
      <div className="px-1">
        <p className="section-eyebrow">Configurações do campo</p>
        <p className="mt-1 text-base font-extrabold text-(--fg)">
          {tool.label}
        </p>
      </div>

      <div className="mt-4 space-y-4">
        <div>
          <p className="px-1 text-[0.8125rem] font-semibold text-(--secondary)">
            Atribuído a
          </p>
          <div className="mt-2 grid gap-2">
            {signers.map((signer) => {
              const isAssigned = field.signerId === signer.id;

              return (
                <button
                  aria-pressed={isAssigned}
                  className={`flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-left text-sm font-bold transition ${
                    isAssigned
                      ? "bg-(--accent-softer) text-(--fg) ring-2 ring-(--accent)"
                      : "bg-(--surface) text-(--fg) hover:bg-(--accent-softer)"
                  }`}
                  key={signer.id}
                  onClick={() => onSignerChange(signer.id)}
                  type="button"
                >
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: signer.color }}
                  />
                  <span className="truncate">{signer.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {field.type === "dropdown" ? (
          <div>
            <label
              className="block px-1 text-[0.8125rem] font-semibold text-(--secondary)"
              htmlFor={optionsId}
            >
              Opções
            </label>
            <textarea
              aria-describedby={`${optionsId}-help`}
              className="field-input mt-2 min-h-32 resize-y leading-6"
              id={optionsId}
              onChange={(event) => {
                setOptionsDraft(event.target.value);
                onSetOptions(parseOptionLines(event.target.value));
              }}
              placeholder={"Sim\nNão\nNão tenho certeza"}
              spellCheck={false}
              value={shownOptions}
            />
            <p
              className={`mt-1.5 px-1 text-xs leading-5 ${
                optionCount < 2
                  ? "font-semibold text-(--warning)"
                  : "text-(--tertiary)"
              }`}
              id={`${optionsId}-help`}
            >
              {optionCount < 2
                ? "Uma opção por linha. Adicione pelo menos duas."
                : `Uma opção por linha. ${String(optionCount)} de até ${String(MAX_FIELD_OPTIONS)}. O signatário escolhe uma.`}
            </p>
          </div>
        ) : null}

        {field.type === "radio" ? (
          <div>
            <label
              className="block px-1 text-[0.8125rem] font-semibold text-(--secondary)"
              htmlFor={labelId}
            >
              Significado deste botão
            </label>
            <input
              aria-describedby={`${labelId}-help`}
              className="field-input mt-2"
              id={labelId}
              maxLength={MAX_FIELD_OPTION_LENGTH}
              onChange={(event) => {
                setLabelDraft(event.target.value);
                onSetLabel(
                  toWellFormedText(event.target.value).trim() || undefined,
                );
              }}
              placeholder="Sim"
              value={shownLabel}
            />
            <p
              className={`mt-1.5 px-1 text-xs leading-5 ${
                groupSize < 2
                  ? "font-semibold text-(--warning)"
                  : "text-(--tertiary)"
              }`}
              id={`${labelId}-help`}
            >
              {groupSize < 2
                ? "Um botão de opção precisa de pelo menos mais um no mesmo grupo."
                : `${String(groupSize)} botões neste grupo. O signatário escolhe um.`}
            </p>
            <button
              className="btn-quiet mt-2 w-full"
              disabled={groupSize >= MAX_RADIO_GROUP_BUTTONS}
              onClick={onAddRadioButton}
              type="button"
            >
              + Adicionar botão a este grupo
            </button>
          </div>
        ) : null}

        {isOptionalField ? (
          <div>
            <p className="px-1 text-[0.8125rem] font-semibold text-(--secondary)">
              {field.type === "radio"
                ? "Obrigatório (todo o grupo)"
                : "Obrigatório"}
            </p>
            <div className="segmented mt-2 flex w-full">
              {[
                {
                  label: "Obrigatório",
                  value: true,
                },
                {
                  label: "Opcional",
                  value: false,
                },
              ].map((option) => (
                <button
                  aria-pressed={field.required === option.value}
                  className="segmented-item flex-1"
                  key={option.label}
                  onClick={() => onSetRequired(option.value)}
                  type="button"
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {pageCount > 1 ? (
          <div className="space-y-2.5 border-t border-(--border) pt-3">
            <Button
              className="w-full gap-2"
              onClick={onOpenReplicate}
              size="sm"
              type="button"
              variant="outline"
            >
              <CopyPlusIcon className="h-4 w-4" />
              Replicar para páginas
            </Button>

            {replicaGroupCount > 1 ? (
              <div className="space-y-2 rounded-xl border border-(--border) bg-(--surface-subtle) p-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-(--secondary)">
                  <LayersIcon className="h-3.5 w-3.5 text-(--accent)" />
                  Grupo replicado • {replicaGroupCount} págs.
                </div>
                <div className="flex flex-col gap-1.5">
                  <button
                    className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-(--border) bg-white px-2.5 text-xs font-medium text-(--fg) transition hover:bg-(--surface)"
                    onClick={onSyncReplicaGroup}
                    type="button"
                  >
                    <RefreshCwIcon className="h-3.5 w-3.5" />
                    Sincronizar posição/tamanho
                  </button>
                  {confirmRemoveCopies ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        className="inline-flex h-8 flex-1 items-center justify-center rounded-lg border border-(--border) bg-white px-2 text-xs font-medium text-(--secondary)"
                        onClick={() => setConfirmRemoveCopies(false)}
                        type="button"
                      >
                        Cancelar
                      </button>
                      <button
                        className="inline-flex h-8 flex-1 items-center justify-center rounded-lg bg-rose-600 px-2 text-xs font-semibold text-white hover:bg-rose-700"
                        onClick={() => {
                          setConfirmRemoveCopies(false);
                          onRemoveReplicaGroup();
                        }}
                        type="button"
                      >
                        Confirmar
                      </button>
                    </div>
                  ) : (
                    <button
                      className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-white px-2.5 text-xs font-medium text-rose-700 transition hover:bg-rose-50"
                      onClick={() => setConfirmRemoveCopies(true)}
                      type="button"
                    >
                      Remover todas as cópias
                    </button>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <Button
          className="w-full bg-(--danger-soft) text-(--danger) hover:bg-[#fbd9d6]"
          onClick={onDelete}
          type="button"
          variant="ghost"
        >
          Excluir
        </Button>
      </div>
    </section>
  );
}

function handleToolSelect(
  tool: PrepareFieldType,
  setArmedTool: Dispatch<SetStateAction<PrepareFieldType | null>>,
  setSelectedFieldId: Dispatch<SetStateAction<string | null>>,
  setIsMobileToolsOpen: Dispatch<SetStateAction<boolean>>,
) {
  setSelectedFieldId(null);
  setArmedTool((currentTool) => (currentTool === tool ? null : tool));
  setIsMobileToolsOpen(false);
}

function placeField(
  event: MouseEvent<HTMLButtonElement>,
  activePage: number,
  armedTool: PrepareFieldType,
  fieldCounterRef: MutableRefObject<number>,
  selectedSignerId: string,
  setArmedTool: Dispatch<SetStateAction<PrepareFieldType | null>>,
  setFields: Dispatch<SetStateAction<PrepareField[]>>,
  setSelectedFieldId: Dispatch<SetStateAction<string | null>>,
) {
  const pageRect = event.currentTarget.getBoundingClientRect();
  const tool = getFieldTool(armedTool);
  const nextRect = placeFieldAtViewportPoint({
    clientX: event.clientX - pageRect.left,
    clientY: event.clientY - pageRect.top,
    fieldHeight: tool.defaultHeight,
    fieldWidth: tool.defaultWidth,
    viewportHeight: pageRect.height,
    viewportWidth: pageRect.width,
  });

  fieldCounterRef.current += 1;
  const nextField: PrepareField = {
    ...nextRect,
    // A radio button starts a group of its own; more are added from the
    // inspector.
    groupId: tool.type === "radio" ? newLocalId() : undefined,
    id:
      typeof window !== "undefined" && "crypto" in window
        ? window.crypto.randomUUID()
        : `field-${fieldCounterRef.current}`,
    label: tool.type === "radio" ? "Opção 1" : undefined,
    options: tool.type === "dropdown" ? [] : undefined,
    page: activePage,
    // Text, number and checkbox fields start optional; a dropdown or a
    // group of radio buttons is usually a question that needs an answer.
    required:
      tool.type === "text" || tool.type === "number" || tool.type === "checkbox"
        ? false
        : true,
    signerId: selectedSignerId,
    type: tool.type,
  };

  releaseStaleFocusForCanvas(document.activeElement);
  setFields((currentFields) => [...currentFields, nextField]);
  setSelectedFieldId(nextField.id);
  setArmedTool(null);
}

function reassignField(
  fieldId: string,
  signerId: string,
  setFields: Dispatch<SetStateAction<PrepareField[]>>,
) {
  setFields((currentFields) => {
    const target = currentFields.find((field) => field.id === fieldId);

    // The buttons of a radio group are answered by one person.
    return currentFields.map((field) =>
      target && isSameChoice(target, field) ? { ...field, signerId } : field,
    );
  });
}

function updateField(
  fieldId: string,
  patch: Pick<Partial<PrepareField>, "label" | "options">,
  setFields: Dispatch<SetStateAction<PrepareField[]>>,
) {
  setFields((currentFields) =>
    currentFields.map((field) =>
      field.id === fieldId ? { ...field, ...patch } : field,
    ),
  );
}

/** Adds a radio button just below this one, in the same group. */
function addRadioButton(
  fieldId: string,
  setFields: Dispatch<SetStateAction<PrepareField[]>>,
  setSelectedFieldId: Dispatch<SetStateAction<string | null>>,
) {
  const nextId = newLocalId();

  setFields((currentFields) => {
    const source = currentFields.find((field) => field.id === fieldId);

    if (!source || source.type !== "radio" || !source.groupId) {
      return currentFields;
    }

    const group = currentFields.filter((field) => isSameChoice(source, field));

    if (
      group.length >= MAX_RADIO_GROUP_BUTTONS ||
      currentFields.some((field) => field.id === nextId)
    ) {
      return currentFields;
    }

    // Below the lowest button of the group on this page, or as low as the
    // page allows.
    const lowest = group
      .filter((field) => field.page === source.page)
      .reduce((bottom, field) => Math.max(bottom, field.y), source.y);

    return [
      ...currentFields,
      {
        ...source,
        id: nextId,
        label: `Opção ${String(group.length + 1)}`,
        y: Math.min(1 - source.height, lowest + source.height * 1.6),
      },
    ];
  });
  setSelectedFieldId(nextId);
}

function moveField(
  fieldId: string,
  deltaX: number,
  deltaY: number,
  setFields: Dispatch<SetStateAction<PrepareField[]>>,
) {
  if (deltaX === 0 && deltaY === 0) {
    return;
  }

  setFields((currentFields) =>
    currentFields.map((field) =>
      field.id === fieldId
        ? {
            ...field,
            ...moveFieldRect({
              deltaX,
              deltaY,
              rect: field,
            }),
          }
        : field,
    ),
  );
}

function resizeField(
  fieldId: string,
  corner: FieldResizeHandle,
  deltaX: number,
  deltaY: number,
  setFields: Dispatch<SetStateAction<PrepareField[]>>,
) {
  if (deltaX === 0 && deltaY === 0) {
    return;
  }

  setFields((currentFields) =>
    currentFields.map((field) => {
      if (field.id !== fieldId) {
        return field;
      }

      const tool = getFieldTool(field.type);
      const resizedRect = resizeFieldRectFromHandle({
        corner,
        deltaX,
        deltaY,
        minHeight: tool.minHeight,
        minWidth: tool.minWidth,
        rect: field,
      });

      return {
        ...field,
        ...resizedRect,
      };
    }),
  );
}

function setFieldRequired(
  fieldId: string,
  required: boolean,
  setFields: Dispatch<SetStateAction<PrepareField[]>>,
) {
  setFields((currentFields) => {
    const target = currentFields.find((field) => field.id === fieldId);

    if (!target || !canBeOptional(target.type)) {
      return currentFields;
    }

    // A radio group is required or optional as a whole.
    return currentFields.map((field) =>
      isSameChoice(target, field) ? { ...field, required } : field,
    );
  });
}

function deleteField(
  fieldId: string,
  setFields: Dispatch<SetStateAction<PrepareField[]>>,
  setSelectedFieldId: Dispatch<SetStateAction<string | null>>,
) {
  setFields((currentFields) =>
    currentFields.filter((field) => field.id !== fieldId),
  );
  setSelectedFieldId(null);
}

function changePage(
  nextPage: number,
  pageCount: number,
  setActivePage: Dispatch<SetStateAction<number>>,
  setSelectedFieldId: Dispatch<SetStateAction<string | null>>,
  setArmedTool: Dispatch<SetStateAction<PrepareFieldType | null>>,
) {
  setActivePage(clamp(nextPage, 1, pageCount));
  setSelectedFieldId(null);
  setArmedTool(null);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}
