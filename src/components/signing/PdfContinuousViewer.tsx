"use client";

import {
  AlertTriangleIcon,
  DownloadIcon,
  ExternalLinkIcon,
  MinusIcon,
  PlusIcon,
  RefreshCwIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  loadPdfJsModule,
  PDF_JS_STANDARD_FONT_DATA_URL,
} from "@/lib/pdfjs-client";

type PdfJsModule = Awaited<ReturnType<typeof loadPdfJsModule>>;
type PdfDocumentProxy = Awaited<
  ReturnType<PdfJsModule["getDocument"]>["promise"]
>;
type PdfPageProxy = Awaited<ReturnType<PdfDocumentProxy["getPage"]>>;
type PdfRenderTask = ReturnType<PdfPageProxy["render"]>;

export type PdfPageDimension = {
  heightPt: number;
  pageNumber: number;
  widthPt: number;
};

type PdfContinuousViewerProps = {
  documentUrl: string;
  /** Dimensões conhecidas das páginas (evita salto de layout antes do load). */
  pages?: PdfPageDimension[];
  /** Overlay opcional por página (ex.: campos interativos de assinatura). */
  renderPageOverlay?: (pageNumber: number) => ReactNode;
  /** Callback opcional quando o documento termina de carregar ou falha. */
  onDocumentStateChange?: (state: "error" | "loading" | "ready") => void;
};

const MIN_ZOOM = 0.75;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.25;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

function appendDownloadParam(url: string): string {
  if (!url) {
    return url;
  }

  try {
    const isAbsolute = /^https?:\/\//i.test(url);
    const parsed = new URL(
      url,
      typeof window !== "undefined" ? window.location.origin : "http://localhost",
    );
    parsed.searchParams.set("download", "1");
    return isAbsolute
      ? parsed.toString()
      : `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return url.includes("?") ? `${url}&download=1` : `${url}?download=1`;
  }
}

export function PdfContinuousViewer({
  documentUrl,
  onDocumentStateChange,
  pages: initialPages,
  renderPageOverlay,
}: PdfContinuousViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const [pdfDoc, setPdfDoc] = useState<PdfDocumentProxy | null>(null);
  const [pageCount, setPageCount] = useState<number>(initialPages?.length ?? 0);
  const [loadState, setLoadState] = useState<"error" | "loading" | "ready">(
    "loading",
  );
  const [retryTick, setRetryTick] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(0);
  const [visiblePage, setVisiblePage] = useState(1);
  const [renderedPages, setRenderedPages] = useState<Set<number>>(
    () => new Set([1, 2]),
  );

  // Mede a largura disponível do container para ajuste fit-to-width
  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }

    const measure = () => {
      const next = Math.max(260, Math.floor(el.clientWidth - 24));
      setContainerWidth((prev) => (Math.abs(prev - next) >= 4 ? next : prev));
    };

    measure();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }

    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Carrega o PDF dinamicamente no cliente (zero SSR)
  useEffect(() => {
    let active = true;
    let activeDoc: PdfDocumentProxy | null = null;
    let loadingTask: ReturnType<PdfJsModule["getDocument"]> | null = null;

    setLoadState("loading");
    onDocumentStateChange?.("loading");
    setPdfDoc(null);

    async function load() {
      try {
        const pdfjs = await loadPdfJsModule();
        loadingTask = pdfjs.getDocument({
          standardFontDataUrl: PDF_JS_STANDARD_FONT_DATA_URL,
          url: documentUrl,
        });
        const doc = await loadingTask.promise;

        if (!active) {
          await doc.destroy();
          return;
        }

        activeDoc = doc;
        setPdfDoc(doc);
        setPageCount(doc.numPages);
        setLoadState("ready");
        onDocumentStateChange?.("ready");
      } catch {
        if (!active) {
          return;
        }
        setLoadState("error");
        onDocumentStateChange?.("error");
      }
    }

    void load();

    return () => {
      active = false;
      if (loadingTask) {
        void loadingTask.destroy().catch(() => undefined);
      }
      if (activeDoc) {
        void activeDoc.destroy().catch(() => undefined);
      }
    };
  }, [documentUrl, onDocumentStateChange, retryTick]);

  // IntersectionObserver para lazy rendering e detecção da página visível
  useEffect(() => {
    if (loadState !== "ready" || pageCount === 0) {
      return;
    }

    if (typeof IntersectionObserver === "undefined") {
      const all = new Set<number>();
      for (let i = 1; i <= pageCount; i += 1) {
        all.add(i);
      }
      setRenderedPages(all);
      return;
    }

    const lazyObserver = new IntersectionObserver(
      (entries) => {
        const newlyVisible: number[] = [];
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const pageNum = Number(
              (entry.target as HTMLElement).dataset.pdfPage,
            );
            if (Number.isInteger(pageNum) && pageNum >= 1) {
              newlyVisible.push(pageNum);
            }
          }
        }
        if (newlyVisible.length > 0) {
          setRenderedPages((prev) => {
            let changed = false;
            const next = new Set(prev);
            for (const p of newlyVisible) {
              if (!next.has(p)) {
                next.add(p);
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        }
      },
      { rootMargin: "450px 0px" },
    );

    const ratios = new Map<number, number>();
    const activeObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const pageNum = Number(
            (entry.target as HTMLElement).dataset.pdfPage,
          );
          if (Number.isInteger(pageNum) && pageNum >= 1) {
            ratios.set(pageNum, entry.isIntersecting ? entry.intersectionRatio : 0);
          }
        }
        let bestPage = 1;
        let bestRatio = -1;
        for (const [pageNum, ratio] of ratios.entries()) {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestPage = pageNum;
          }
        }
        if (bestRatio > 0) {
          setVisiblePage(bestPage);
        }
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] },
    );

    for (const el of pageRefs.current.values()) {
      lazyObserver.observe(el);
      activeObserver.observe(el);
    }

    return () => {
      lazyObserver.disconnect();
      activeObserver.disconnect();
    };
  }, [loadState, pageCount]);

  const registerPageRef = useCallback(
    (pageNumber: number) => (node: HTMLDivElement | null) => {
      if (node) {
        pageRefs.current.set(pageNumber, node);
      } else {
        pageRefs.current.delete(pageNumber);
      }
    },
    [],
  );

  const pageNumbers = Array.from({ length: pageCount }, (_, i) => i + 1);
  const pageMetaByNumber = new Map(
    (initialPages ?? []).map((p) => [p.pageNumber, p]),
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Barra de controles compacta e discreta */}
      <div className="sticky top-[var(--trust-header-height,0px)] z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-(--border) bg-white/95 px-3 py-2 shadow-xs backdrop-blur-md sm:px-4">
        <div className="flex items-center gap-2">
          <span className="rounded-lg bg-(--surface-subtle) px-2.5 py-1 text-xs font-bold text-(--fg) tabular-nums">
            {pageCount > 0
              ? `Página ${visiblePage} de ${pageCount}`
              : "Carregando…"}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <div
            aria-label="Controles de zoom"
            className="inline-flex items-center rounded-xl border border-(--border) bg-(--surface) p-0.5"
          >
            <button
              aria-label="Diminuir zoom"
              className="inline-flex size-8 items-center justify-center rounded-lg text-(--secondary) transition hover:bg-white hover:text-(--fg) disabled:opacity-40"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))}
              type="button"
            >
              <MinusIcon className="size-3.5" />
            </button>
            <button
              aria-label="Restaurar zoom para 100%"
              className="min-w-[3.25rem] rounded-lg px-2 py-1 text-xs font-bold text-(--fg) tabular-nums transition hover:bg-white"
              onClick={() => setZoom(1)}
              type="button"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              aria-label="Aumentar zoom"
              className="inline-flex size-8 items-center justify-center rounded-lg text-(--secondary) transition hover:bg-white hover:text-(--fg) disabled:opacity-40"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
              type="button"
            >
              <PlusIcon className="size-3.5" />
            </button>
          </div>

          <a
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-(--border) bg-white px-3 text-xs font-semibold text-(--fg) transition hover:bg-(--surface)"
            download="documento.pdf"
            href={appendDownloadParam(documentUrl)}
          >
            <DownloadIcon aria-hidden="true" className="size-3.5" />
            <span className="hidden sm:inline">Baixar PDF</span>
          </a>
        </div>
      </div>

      {/* Container do PDF com rolagem horizontal isolada quando ampliado */}
      <div
        className="w-full overflow-x-auto rounded-2xl border border-(--border) bg-[#eef0f5] p-3 sm:p-5"
        ref={containerRef}
      >
        {loadState === "error" ? (
          <div className="mx-auto my-8 max-w-md rounded-2xl border border-(--border) bg-white p-6 text-center shadow-xs">
            <span className="mx-auto inline-flex size-12 items-center justify-center rounded-full bg-(--warning-soft) text-(--warning)">
              <AlertTriangleIcon className="size-6" />
            </span>
            <h3 className="mt-4 text-base font-extrabold text-(--fg)">
              Não foi possível exibir o PDF neste navegador
            </h3>
            <p className="mt-2 text-sm leading-6 text-(--secondary)">
              Houve uma instabilidade de rede ou restrição do aparelho ao
              renderizar as páginas. Você pode tentar novamente ou baixar o
              documento para leitura.
            </p>
            <div className="mt-5 flex flex-col justify-center gap-2.5 sm:flex-row">
              <button
                className="btn-primary inline-flex items-center justify-center gap-2 text-sm"
                onClick={() => setRetryTick((n) => n + 1)}
                type="button"
              >
                <RefreshCwIcon className="size-4" />
                Tentar novamente
              </button>
              <a
                className="btn-quiet inline-flex items-center justify-center gap-2 text-sm"
                href={appendDownloadParam(documentUrl)}
                rel="noopener noreferrer"
                target="_blank"
              >
                <ExternalLinkIcon className="size-4" />
                Abrir / Baixar PDF
              </a>
            </div>
          </div>
        ) : loadState === "loading" && pageCount === 0 ? (
          <div className="mx-auto flex max-w-3xl flex-col gap-4">
            <div className="aspect-[1/1.414] w-full animate-pulse rounded-lg bg-white/80 shadow-xs" />
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4">
            {pageNumbers.map((pageNumber) => {
              const meta = pageMetaByNumber.get(pageNumber);
              const aspectRatio = meta
                ? `${meta.widthPt} / ${meta.heightPt}`
                : "1 / 1.414";
              const targetWidth =
                containerWidth > 0
                  ? Math.round(Math.min(containerWidth, 860) * zoom)
                  : undefined;

              return (
                <div
                  className="relative shrink-0 overflow-hidden rounded-md bg-white shadow-[0_1px_2px_rgba(28,29,43,0.08),0_10px_28px_rgba(28,29,43,0.1)]"
                  data-field-viewport
                  data-pdf-page={pageNumber}
                  key={pageNumber}
                  ref={registerPageRef(pageNumber)}
                  style={{
                    aspectRatio,
                    backgroundColor: "#ffffff",
                    colorScheme: "light",
                    width: targetWidth ? `${targetWidth}px` : "100%",
                  }}
                >
                  {pdfDoc && renderedPages.has(pageNumber) ? (
                    <PdfSingleCanvasPage
                      pageNumber={pageNumber}
                      pdfDoc={pdfDoc}
                      targetWidth={targetWidth ?? 720}
                    />
                  ) : (
                    <div className="flex size-full items-center justify-center bg-white">
                      <div className="size-full animate-pulse bg-slate-100/80" />
                    </div>
                  )}

                  {renderPageOverlay ? renderPageOverlay(pageNumber) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function PdfSingleCanvasPage({
  pageNumber,
  pdfDoc,
  targetWidth,
}: {
  pageNumber: number;
  pdfDoc: PdfDocumentProxy;
  targetWidth: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    let active = true;
    let renderTask: PdfRenderTask | null = null;

    async function draw() {
      const canvas = canvasRef.current;
      if (!canvas || targetWidth <= 0) {
        return;
      }

      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (!active) {
          return;
        }

        const baseViewport = page.getViewport({ scale: 1 });
        const cssScale = targetWidth / baseViewport.width;
        const dpr = Math.min(window.devicePixelRatio || 1, 3);
        const viewport = page.getViewport({ scale: cssScale * dpr });

        const context = canvas.getContext("2d", { alpha: false });
        if (!context) {
          return;
        }

        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));

        // Fundo branco sólido (evita transparência em PDFs sem background)
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);

        renderTask = page.render({
          canvas,
          canvasContext: context,
          viewport,
        });
        await renderTask.promise;

        if (active) {
          setRendered(true);
        }
      } catch (err) {
        // Ignora cancelamentos de renderização ao mudar zoom/largura
        if (
          err &&
          typeof err === "object" &&
          "name" in err &&
          (err as { name?: string }).name === "RenderingCancelledException"
        ) {
          return;
        }
      }
    }

    void draw();

    return () => {
      active = false;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pageNumber, pdfDoc, targetWidth]);

  return (
    <>
      {!rendered ? (
        <div
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-slate-100/80"
        />
      ) : null}
      <canvas
        className="block size-full bg-white"
        ref={canvasRef}
        style={{ backgroundColor: "#ffffff" }}
      />
    </>
  );
}
