"use client";

import {
  ArrowDownIcon,
  ArrowUpIcon,
  Building2,
  FileTextIcon,
  PlusIcon,
  UploadIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  startTransition,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";

import { FieldShell, ShellButton } from "@/components/shared/form-shell";
import { PageHeader } from "@/components/shared/page-header";
import { StepIndicator } from "@/components/shared/step-indicator";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { cacheDraftPdfBlob } from "@/lib/draft-pdf-cache";
import { mergePdfFiles } from "@/lib/pdf-merge";
import {
  renderPdfThumbnail,
  uploadEnvelopeThumbnail,
} from "@/lib/pdf-thumbnail";
import {
  describePdfPreviewFailure,
  PREVIEW_UNAVAILABLE_MESSAGE,
} from "@/lib/pdf-preview-error";
import { assertPdfPreviewRenderable } from "@/lib/pdfjs-client";
import { type CreateEnvelopeResponse } from "@/lib/schemas/envelope";
import {
  classifyEnvelopeCreateFailure,
  ENVELOPE_TITLE_LIMIT_REACHED_MESSAGE,
  ENVELOPE_TITLE_MAX_LENGTH,
  getEnvelopeTitleLengthError,
  suggestEnvelopeTitle,
  validateEnvelopeTitle,
} from "@/lib/upload-validation";

const envelopeSteps = ["Enviar PDF", "Signatários", "Campos", "Revisar"];
const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024;

type UploadErrorCode = "invalid-type" | "preview-unavailable" | "too-large";

type SelectedPdfItem = {
  file: File;
  fileName: string;
  id: string;
  sizeBytes: number;
  sizeLabel: string;
};

const errorMessageMap: Record<UploadErrorCode, string> = {
  "invalid-type": "Apenas arquivos PDF são suportados. Envie PDFs válidos.",
  "preview-unavailable": PREVIEW_UNAVAILABLE_MESSAGE,
  "too-large": "O tamanho total dos arquivos excede o limite de 20 MB.",
};

function formatFileSize(sizeInBytes: number) {
  const sizeInMegabytes = sizeInBytes / (1024 * 1024);

  if (sizeInMegabytes >= 1) {
    return `${sizeInMegabytes.toFixed(1)} MB`;
  }

  return `${Math.max(1, Math.round(sizeInBytes / 1024))} KB`;
}

function isClientVisiblePdf(file: File): boolean {
  const normalizedName = file.name.toLowerCase();

  return (
    normalizedName.endsWith(".pdf") &&
    (file.type.length === 0 || file.type === "application/pdf")
  );
}

function UploadShellLayout({
  activeContextLabel,
  canContinue,
  errorMessage,
  isBusy,
  isDragActive,
  isSubmitting = false,
  onContinue,
  onDropzoneKeyDown,
  onMoveFile,
  onOpenFilePicker,
  onRemoveFile,
  onTitleChange,
  previewUrl,
  selectedFiles,
  statusLabel,
  title,
  titleError,
  titleHelper,
}: {
  activeContextLabel?: string | null;
  canContinue: boolean;
  errorMessage: string | null;
  isBusy: boolean;
  isDragActive: boolean;
  isSubmitting?: boolean;
  onContinue?: () => void;
  onDropzoneKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onMoveFile: (index: number, direction: "down" | "up") => void;
  onOpenFilePicker: () => void;
  onRemoveFile: (id: string) => void;
  onTitleChange: (event: ChangeEvent<HTMLInputElement>) => void;
  previewUrl: string | null;
  selectedFiles: readonly SelectedPdfItem[];
  statusLabel: string;
  title: string;
  titleError: string | null;
  titleHelper: string | null;
}) {
  const dropzoneClasses = isBusy
    ? "border-(--accent) bg-(--accent-softer)"
    : errorMessage
      ? "border-[rgba(180,35,24,0.4)] bg-(--danger-soft)"
      : isDragActive
        ? "border-(--accent) bg-(--accent-softer)"
        : "border-(--border-strong) bg-(--surface) hover:border-(--accent) hover:bg-(--accent-softer)";
  const totalBytes = selectedFiles.reduce(
    (sum, item) => sum + item.sizeBytes,
    0,
  );

  return (
    <div className="space-y-5">
      <PageHeader
        action={
          <Link className="btn-quiet min-h-11 px-4" href="/templates">
            Começar de um modelo
          </Link>
        }
        description="Etapa 1 de 4 - Enviar documento"
        title="Novo envelope"
      />

      {activeContextLabel ? (
        <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50/80 px-3.5 py-1.5 text-xs font-semibold text-indigo-800">
          <Building2 aria-hidden="true" className="size-3.5 shrink-0 text-indigo-600" />
          <span>
            Criando em: <strong className="font-bold">{activeContextLabel}</strong>
          </span>
        </div>
      ) : null}

      <StepIndicator current={1} steps={envelopeSteps} />

      <section
        className="panel p-5 sm:p-8"
        data-animate="enter"
        data-animate-delay="2"
      >
        <div className="space-y-6">
          <FieldShell
            disabled={isBusy}
            error={titleError ?? undefined}
            helper={titleHelper ?? undefined}
            label="Título do envelope"
            maxLength={ENVELOPE_TITLE_MAX_LENGTH}
            name="envelope-title"
            onChange={onTitleChange}
            placeholder="ex.: NDA - Cliente Bravo"
            readOnly={false}
            value={title}
          />

          <div
            aria-busy={isBusy}
            aria-label="Área de envio de documentos"
            className={cn(
              "cursor-pointer rounded-[1.25rem] border-2 border-dashed px-6 py-10 text-center transition sm:px-10 sm:py-12",
              dropzoneClasses,
            )}
            onClick={onOpenFilePicker}
            onDragLeave={isBusy ? undefined : () => undefined}
            onDragOver={undefined}
            onDrop={undefined}
            onKeyDown={onDropzoneKeyDown}
            role="button"
            tabIndex={0}
          >
            <div className="mx-auto flex max-w-xl flex-col items-center gap-4">
              {isBusy ? (
                <>
                  <div
                    aria-label="Progresso do envio"
                    className="h-2 w-full max-w-sm overflow-hidden rounded-full bg-white"
                    role="progressbar"
                  >
                    <div className="h-full w-2/3 animate-pulse rounded-full bg-(--accent)" />
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-lg font-bold tracking-[-0.02em] text-(--fg)">
                      {statusLabel}
                    </p>
                    <p className="text-sm leading-6 text-(--secondary)">
                      Validando o PDF antes de prosseguir para a configuração de
                      signatários.
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-(--accent-soft) text-(--accent)">
                    <UploadIcon
                      aria-hidden="true"
                      className="size-5"
                      strokeWidth={2.2}
                    />
                  </span>
                  <div className="space-y-1.5">
                    <p className="text-lg font-bold tracking-[-0.02em] text-(--fg)">
                      Arraste e solte um ou mais PDFs aqui
                    </p>
                    <p className="text-sm text-(--secondary)">
                      ou{" "}
                      <span className="font-bold text-(--accent-ink) underline decoration-[rgb(var(--accent-rgb)/0.35)] underline-offset-4">
                        clique para selecionar
                      </span>
                    </p>
                  </div>
                  <p className="text-[0.8125rem] font-medium text-(--tertiary)">
                    Apenas PDF - máximo de 20 MB no total (múltiplos arquivos
                    serão unidos na ordem escolhida)
                  </p>
                </>
              )}
            </div>
          </div>

          {errorMessage ? (
            <div
              className="rounded-2xl bg-(--danger-soft) px-5 py-4"
              role="alert"
            >
              <p className="text-sm font-semibold text-(--danger)">
                {errorMessage}
              </p>
            </div>
          ) : null}

          {selectedFiles.length > 0 ? (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="text-sm font-bold text-(--fg)">
                    {selectedFiles.length === 1
                      ? "1 PDF selecionado"
                      : `${selectedFiles.length} PDFs selecionados (${formatFileSize(totalBytes)} no total)`}
                  </p>
                  {selectedFiles.length > 1 ? (
                    <p className="text-xs text-(--secondary)">
                      Os arquivos serão mesclados automaticamente em um único
                      PDF na ordem abaixo.
                    </p>
                  ) : null}
                </div>
                <button
                  className="btn-quiet text-xs"
                  disabled={isBusy}
                  onClick={onOpenFilePicker}
                  type="button"
                >
                  <PlusIcon aria-hidden="true" className="size-3.5" />
                  Adicionar mais PDFs
                </button>
              </div>

              <ol className="space-y-2.5">
                {selectedFiles.map((item, index) => (
                  <li
                    className="well flex items-center gap-3.5 p-3.5 pr-4"
                    key={item.id}
                  >
                    <span className="flex h-[4.5rem] w-14 shrink-0 items-center justify-center">
                      {index === 0 && previewUrl ? (
                        // A blob: URL drawn in this browser from the first file.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          alt=""
                          className="max-h-full max-w-full rounded-[0.375rem] bg-white shadow-[0_1px_2px_rgba(28,29,43,0.08),0_4px_10px_rgba(28,29,43,0.10)] ring-1 ring-[rgba(28,29,43,0.06)]"
                          src={previewUrl}
                        />
                      ) : (
                        <span className="inline-flex size-11 items-center justify-center rounded-xl bg-white text-(--accent)">
                          <FileTextIcon aria-hidden="true" className="size-5" />
                        </span>
                      )}
                    </span>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        {selectedFiles.length > 1 ? (
                          <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-(--accent-soft) text-xs font-bold text-(--accent)">
                            {index + 1}
                          </span>
                        ) : null}
                        <p className="truncate text-sm font-bold text-(--fg)">
                          {item.fileName}
                        </p>
                      </div>
                      <p className="text-[0.8125rem] text-(--tertiary)">
                        {item.sizeLabel}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {selectedFiles.length > 1 ? (
                        <>
                          <button
                            aria-label={`Subir ${item.fileName}`}
                            className="btn-quiet px-2 py-1.5"
                            disabled={isBusy || index === 0}
                            onClick={() => onMoveFile(index, "up")}
                            type="button"
                          >
                            <ArrowUpIcon
                              aria-hidden="true"
                              className="size-4"
                            />
                          </button>
                          <button
                            aria-label={`Descer ${item.fileName}`}
                            className="btn-quiet px-2 py-1.5"
                            disabled={
                              isBusy || index === selectedFiles.length - 1
                            }
                            onClick={() => onMoveFile(index, "down")}
                            type="button"
                          >
                            <ArrowDownIcon
                              aria-hidden="true"
                              className="size-4"
                            />
                          </button>
                        </>
                      ) : null}
                      <Button
                        disabled={isBusy}
                        onClick={() => onRemoveFile(item.id)}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        Remover
                      </Button>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          <div className="flex justify-end">
            <ShellButton
              disabled={!canContinue}
              loading={isSubmitting}
              onClick={onContinue}
            >
              Próximo -&gt;
            </ShellButton>
          </div>
        </div>
      </section>
    </div>
  );
}

// Sends the PDF straight to Vercel Blob with a signed URL from /api/uploads,
// then tells the app where it is. The Blob SDK is loaded only when used.
async function createDraftFromDirectUpload(input: {
  file: File;
  title: string;
  uploadPrefix: string;
}) {
  const { uploadPresigned } = await import("@vercel/blob/client");
  const uploadKey = `${input.uploadPrefix}${crypto.randomUUID()}.pdf`;

  await uploadPresigned(uploadKey, input.file, {
    access: "private",
    contentType: "application/pdf",
    handleUploadUrl: "/api/uploads",
  });

  return fetch("/api/envelopes", {
    body: JSON.stringify({
      filename: input.file.name,
      title: input.title,
      uploadKey,
    }),
    headers: { "content-type": "application/json" },
    method: "POST",
  });
}

async function createDraftFromForm(input: { file: File; title: string }) {
  const formData = new FormData();

  formData.append("file", input.file);
  formData.append("title", input.title);

  return fetch("/api/envelopes", {
    body: formData,
    method: "POST",
  });
}

type UploadShellProps = {
  /** Current Empresa › Departamento context where the envelope will be created. */
  activeContextLabel?: string | null;
  /**
   * Where this user's browser may upload directly, ending in a slash, or
   * null when uploads go through the app.
   */
  directUploadPrefix?: string | null;
};

export function UploadShell({
  activeContextLabel = null,
  directUploadPrefix = null,
}: UploadShellProps) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<SelectedPdfItem[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [serverTitleError, setServerTitleError] = useState<string | null>(null);
  const [isCreatingDraft, setIsCreatingDraft] = useState(false);
  const [statusLabel, setStatusLabel] = useState("Enviando...");
  const [autoFilledTitle, setAutoFilledTitle] = useState<string | null>(null);
  const [isDragActive, setIsDragActive] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // The first page of the first file as a small picture: shown beside the
  // file name here, then saved as the envelope's dashboard thumbnail.
  const thumbnailRef = useRef<Promise<Blob | null> | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  function startThumbnail(file: File | null) {
    setPreviewUrl(null);

    if (!file) {
      thumbnailRef.current = null;
      return;
    }

    const thumbnail = file
      .arrayBuffer()
      .then((buffer) => renderPdfThumbnail(new Uint8Array(buffer)))
      .catch(() => null);

    thumbnailRef.current = thumbnail;

    void thumbnail.then((blob) => {
      if (blob && thumbnailRef.current === thumbnail) {
        setPreviewUrl(URL.createObjectURL(blob));
      }
    });
  }

  async function parseResponse<T>(
    response: Response,
  ): Promise<{ data: T | null; error: string | null }> {
    const payload = (await response.json().catch(() => null)) as
      { error?: string } | T | null;

    if (!response.ok) {
      return {
        data: null,
        error:
          payload && typeof payload === "object" && "error" in payload
            ? (payload.error ?? "Algo deu errado. Tente novamente.")
            : "Algo deu errado. Tente novamente.",
      };
    }

    return {
      data: payload as T,
      error: null,
    };
  }

  function appendFiles(incomingFiles: readonly File[]) {
    setIsDragActive(false);

    if (incomingFiles.length === 0) {
      return;
    }

    for (const file of incomingFiles) {
      if (!isClientVisiblePdf(file)) {
        setErrorMessage(errorMessageMap["invalid-type"]);
        return;
      }
    }

    const addedItems: SelectedPdfItem[] = incomingFiles.map((file) => ({
      file,
      fileName: file.name,
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      sizeBytes: file.size,
      sizeLabel: formatFileSize(file.size),
    }));

    const nextFiles = [...selectedFiles, ...addedItems];
    const combinedSize = nextFiles.reduce(
      (sum, item) => sum + item.sizeBytes,
      0,
    );

    if (combinedSize > MAX_FILE_SIZE_BYTES) {
      setErrorMessage(errorMessageMap["too-large"]);
      return;
    }

    const previousFirst = selectedFiles[0]?.file ?? null;
    const nextFirst = nextFiles[0]?.file ?? null;

    setSelectedFiles(nextFiles);
    setErrorMessage(null);

    if (nextFirst && nextFirst !== previousFirst) {
      startThumbnail(nextFirst);
    }

    if (
      nextFirst &&
      (title.trim().length === 0 ||
        (autoFilledTitle !== null && title === autoFilledTitle))
    ) {
      const suggestion = suggestEnvelopeTitle(nextFirst.name);
      setTitle(suggestion);
      setAutoFilledTitle(suggestion);
      setServerTitleError(null);
    }
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files ? Array.from(event.target.files) : [];
    appendFiles(files);
    event.target.value = "";
  }

  function handleMoveFile(index: number, direction: "down" | "up") {
    const targetIndex = direction === "up" ? index - 1 : index + 1;

    if (
      targetIndex < 0 ||
      targetIndex >= selectedFiles.length ||
      isCreatingDraft
    ) {
      return;
    }

    const nextFiles = [...selectedFiles];
    const [moved] = nextFiles.splice(index, 1);
    nextFiles.splice(targetIndex, 0, moved!);

    const previousFirst = selectedFiles[0]?.file ?? null;
    const nextFirst = nextFiles[0]?.file ?? null;

    setSelectedFiles(nextFiles);

    if (nextFirst !== previousFirst) {
      startThumbnail(nextFirst);
      if (
        nextFirst &&
        autoFilledTitle !== null &&
        title === autoFilledTitle
      ) {
        const suggestion = suggestEnvelopeTitle(nextFirst.name);
        setTitle(suggestion);
        setAutoFilledTitle(suggestion);
      }
    }
  }

  function handleRemoveFile(id: string) {
    const nextFiles = selectedFiles.filter((item) => item.id !== id);
    const previousFirst = selectedFiles[0]?.file ?? null;
    const nextFirst = nextFiles[0]?.file ?? null;

    setSelectedFiles(nextFiles);
    setErrorMessage(null);

    if (nextFiles.length === 0) {
      startThumbnail(null);
      if (autoFilledTitle && title === autoFilledTitle) {
        setTitle("");
      }
      setAutoFilledTitle(null);
      return;
    }

    if (nextFirst !== previousFirst) {
      startThumbnail(nextFirst);
      if (
        nextFirst &&
        autoFilledTitle !== null &&
        title === autoFilledTitle
      ) {
        const suggestion = suggestEnvelopeTitle(nextFirst.name);
        setTitle(suggestion);
        setAutoFilledTitle(suggestion);
      }
    }
  }

  function handleTitleChange(event: ChangeEvent<HTMLInputElement>) {
    const nextTitle = event.target.value;
    setTitle(nextTitle);
    setServerTitleError(null);

    if (autoFilledTitle && nextTitle !== autoFilledTitle) {
      setAutoFilledTitle(null);
    }
  }

  function openFilePicker() {
    if (isCreatingDraft) {
      return;
    }

    fileInputRef.current?.click();
  }

  function handleDropzoneKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openFilePicker();
    }
  }

  async function handleContinue() {
    if (isCreatingDraft || selectedFiles.length === 0) {
      return;
    }

    const clientTitleError = validateEnvelopeTitle(title);

    if (clientTitleError) {
      setServerTitleError(clientTitleError);
      return;
    }

    setIsCreatingDraft(true);
    setStatusLabel(
      selectedFiles.length > 1 ? "Mesclando e enviando PDFs..." : "Enviando...",
    );
    setErrorMessage(null);
    setServerTitleError(null);

    const thumbnailForDraft = thumbnailRef.current;

    try {
      let consolidatedFile: File;

      try {
        consolidatedFile = await mergePdfFiles(
          selectedFiles.map((item) => item.file),
        );
      } catch (error) {
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Não foi possível mesclar os arquivos PDF selecionados.",
        );
        setIsCreatingDraft(false);
        return;
      }

      if (consolidatedFile.size > MAX_FILE_SIZE_BYTES) {
        setErrorMessage(errorMessageMap["too-large"]);
        setIsCreatingDraft(false);
        return;
      }

      try {
        await assertPdfPreviewRenderable(consolidatedFile);
      } catch (error) {
        console.error(
          "Failed to validate the PDF preview before draft creation.",
          error,
        );
        setErrorMessage(describePdfPreviewFailure(error));
        setIsCreatingDraft(false);
        return;
      }

      const draftInput = { file: consolidatedFile, title: title.trim() };
      const response = directUploadPrefix
        ? await createDraftFromDirectUpload({
            ...draftInput,
            uploadPrefix: directUploadPrefix,
          })
        : await createDraftFromForm(draftInput);
      const payload = await parseResponse<CreateEnvelopeResponse>(response);

      if (!payload.data || payload.error) {
        const failure = classifyEnvelopeCreateFailure({
          error: payload.error,
          status: response.status,
        });

        if (failure.target === "title") {
          setServerTitleError(failure.message);
        } else {
          setErrorMessage(failure.message);
        }

        if (failure.clearSelectedFile) {
          setSelectedFiles([]);
          startThumbnail(null);
        }

        setIsCreatingDraft(false);
        return;
      }

      try {
        await cacheDraftPdfBlob(payload.data.envelopeId, consolidatedFile);
      } catch (error) {
        console.error(
          "Failed to cache the uploaded PDF for local preview.",
          error,
        );
      }

      const createdEnvelopeId = payload.data.envelopeId;

      void thumbnailForDraft?.then((thumbnail) =>
        thumbnail
          ? uploadEnvelopeThumbnail(createdEnvelopeId, thumbnail)
          : false,
      );

      const redirectPath = payload.data.redirectPath;

      startTransition(() => {
        router.push(redirectPath);
      });
    } catch {
      setErrorMessage("Algo deu errado. Tente novamente.");
      setIsCreatingDraft(false);
    }
  }

  const titleError = getEnvelopeTitleLengthError(title) ?? serverTitleError;
  const titleHelper =
    !titleError && title.length >= ENVELOPE_TITLE_MAX_LENGTH
      ? ENVELOPE_TITLE_LIMIT_REACHED_MESSAGE
      : null;
  const canContinue =
    !isCreatingDraft &&
    selectedFiles.length > 0 &&
    validateEnvelopeTitle(title) === null;

  return (
    <div
      onDragLeave={() => setIsDragActive(false)}
      onDragOver={(event) => {
        event.preventDefault();
        if (!isCreatingDraft) {
          setIsDragActive(true);
        }
      }}
      onDrop={(event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();

        if (isCreatingDraft) {
          return;
        }

        const dropped = event.dataTransfer.files
          ? Array.from(event.dataTransfer.files)
          : [];
        appendFiles(dropped);
      }}
    >
      <input
        accept=".pdf,application/pdf"
        aria-label="Enviar PDFs"
        className="sr-only"
        multiple
        onChange={handleInputChange}
        ref={fileInputRef}
        type="file"
      />
      <UploadShellLayout
        activeContextLabel={activeContextLabel}
        canContinue={canContinue}
        errorMessage={errorMessage}
        isBusy={isCreatingDraft}
        isDragActive={isDragActive}
        isSubmitting={isCreatingDraft}
        onContinue={handleContinue}
        onDropzoneKeyDown={handleDropzoneKeyDown}
        onMoveFile={handleMoveFile}
        onOpenFilePicker={openFilePicker}
        onRemoveFile={handleRemoveFile}
        onTitleChange={handleTitleChange}
        previewUrl={previewUrl}
        selectedFiles={selectedFiles}
        statusLabel={statusLabel}
        title={title}
        titleError={titleError}
        titleHelper={titleHelper}
      />
    </div>
  );
}
