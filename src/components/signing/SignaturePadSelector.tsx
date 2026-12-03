"use client";

import { EraserIcon, KeyboardIcon, PenToolIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import {
  DEFAULT_BRAND_COLOR,
  normalizeBrandColor,
} from "@/lib/brand-color";
import { cn } from "@/lib/cn";
import {
  DEFAULT_SIGNATURE_FONT_ID,
  formatInitialSignatureName,
  getCardPreviewSignatureName,
  getSignatureFontById,
  SIGNATURE_FONTS,
  type SignatureFontId,
  type SignatureMode,
} from "@/lib/signature-fonts";
import { extractSignatureInitials } from "@/lib/signature-initials";

export type SignaturePadValue = {
  drawnDataUrl: string | null;
  initialsDrawnDataUrl: string | null;
  initialsText: string;
  mode: SignatureMode;
  signatureFont: SignatureFontId;
  signatureText: string;
};

type SignaturePadSelectorProps = {
  brandColor?: string | null;
  disabled?: boolean;
  hasInitialsFields?: boolean;
  initialDrawnDataUrl?: string | null;
  initialFont?: SignatureFontId;
  initialInitialsDrawnDataUrl?: string | null;
  initialInitialsText?: string;
  initialMode?: SignatureMode;
  initialText?: string;
  onChange: (value: SignaturePadValue) => void;
  signerName: string;
};

/**
 * Renders the typed cursive signature to a high-resolution transparent PNG
 * (`scale = 3`, `#0F172A` ink) after ensuring the Google Font is loaded,
 * automatically fitting long names with Portuguese accents/cedillas without clipping.
 */
export async function renderTypedSignatureToPngDataUrl({
  fontId,
  text,
  variant = "signature",
}: {
  fontId: SignatureFontId;
  text: string;
  variant?: "initials" | "signature";
}): Promise<string> {
  const cleanText = text.trim();
  const font = getSignatureFontById(fontId);

  // Resolve the actual loaded CSS font-family name from next/font/google CSS var
  let resolvedFamily = `"${font.fontFamily}", cursive`;
  if (typeof window !== "undefined") {
    const computed =
      getComputedStyle(document.documentElement)
        .getPropertyValue(font.cssVar)
        .trim() ||
      getComputedStyle(document.body).getPropertyValue(font.cssVar).trim();
    if (computed) {
      resolvedFamily = `${computed}, "${font.fontFamily}", cursive`;
    }
  }

  const fontWeight = font.weight;

  if (typeof document !== "undefined" && "fonts" in document) {
    try {
      await document.fonts.ready;
      await document.fonts.load(`${fontWeight} 64px ${resolvedFamily}`, cleanText);
    } catch {
      // Proceed with whatever font is available
    }
  }

  const logicalWidth = variant === "initials" ? 180 : 360;
  const logicalHeight = 96;
  const scale = 3;
  const canvas = document.createElement("canvas");
  canvas.width = logicalWidth * scale;
  canvas.height = logicalHeight * scale;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Não foi possível inicializar o canvas de assinatura.");
  }

  ctx.scale(scale, scale);
  ctx.clearRect(0, 0, logicalWidth, logicalHeight);
  ctx.fillStyle = "#0F172A";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const horizontalPadding = variant === "initials" ? 12 : 18;
  const maxWidth = logicalWidth - horizontalPadding * 2;
  let fontSize =
    variant === "initials"
      ? font.id === "great-vibes" || font.id === "allura"
        ? 50
        : 44
      : font.id === "great-vibes" || font.id === "allura"
        ? 44
        : 38;
  const minFontSize = 14;

  ctx.font = `${fontWeight} ${fontSize}px ${resolvedFamily}`;
  let measured = ctx.measureText(cleanText).width;

  while (measured > maxWidth && fontSize > minFontSize) {
    fontSize -= 1;
    ctx.font = `${fontWeight} ${fontSize}px ${resolvedFamily}`;
    measured = ctx.measureText(cleanText).width;
  }

  ctx.fillText(cleanText, logicalWidth / 2, logicalHeight / 2 + 2, maxWidth);

  return canvas.toDataURL("image/png");
}

function AutoFitSignaturePreview({
  baseFontSize,
  className,
  fontFamily,
  fontWeight,
  minScale = 0.42,
  text,
}: {
  baseFontSize: number;
  className?: string;
  fontFamily: string;
  fontWeight: number;
  minScale?: number;
  text: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const textEl = textRef.current;
    if (!container || !textEl) {
      return;
    }

    const updateScale = () => {
      const availableWidth = container.clientWidth;
      const contentWidth = textEl.scrollWidth;
      if (availableWidth > 0 && contentWidth > availableWidth) {
        setScale(Math.max(minScale, availableWidth / contentWidth));
      } else {
        setScale(1);
      }
    };

    updateScale();

    if (typeof document !== "undefined" && "fonts" in document) {
      void document.fonts.ready.then(updateScale);
    }

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateScale);
      observer.observe(container);
      return () => observer.disconnect();
    }
  }, [baseFontSize, fontFamily, fontWeight, minScale, text]);

  return (
    <div
      className={cn(
        "flex w-full items-center justify-center overflow-hidden",
        className,
      )}
      ref={containerRef}
    >
      <span
        className="inline-block origin-center whitespace-nowrap text-[#0F172A] transition-transform duration-150"
        ref={textRef}
        style={{
          fontFamily,
          fontSize: `${baseFontSize}px`,
          fontWeight,
          lineHeight: 1.35,
          transform: scale < 1 ? `scale(${scale})` : undefined,
        }}
      >
        {text}
      </span>
    </div>
  );
}

export function SignaturePadSelector({
  brandColor,
  disabled = false,
  hasInitialsFields = false,
  initialDrawnDataUrl = null,
  initialFont = DEFAULT_SIGNATURE_FONT_ID,
  initialInitialsDrawnDataUrl = null,
  initialInitialsText,
  initialMode = "typed",
  initialText,
  onChange,
  signerName,
}: SignaturePadSelectorProps) {
  const formattedDefaultName = formatInitialSignatureName(signerName);
  const defaultInitials = extractSignatureInitials(signerName);
  const [mode, setMode] = useState<SignatureMode>(initialMode);
  const [signatureFont, setSignatureFont] =
    useState<SignatureFontId>(initialFont);
  const [signatureText, setSignatureText] = useState<string>(() =>
    initialText ? formatInitialSignatureName(initialText) : formattedDefaultName,
  );
  const [initialsText, setInitialsText] = useState<string>(() =>
    initialInitialsText?.trim()
      ? initialInitialsText.trim().toLocaleUpperCase("pt-BR").slice(0, 8)
      : defaultInitials,
  );
  const [drawnDataUrl, setDrawnDataUrl] = useState<string | null>(
    initialDrawnDataUrl,
  );
  const [initialsDrawnDataUrl, setInitialsDrawnDataUrl] = useState<
    string | null
  >(initialInitialsDrawnDataUrl);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const hasStrokeRef = useRef(false);

  const initialsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingInitialsRef = useRef(false);
  const hasInitialsStrokeRef = useRef(false);

  const brandHex = normalizeBrandColor(brandColor) ?? DEFAULT_BRAND_COLOR;
  const activeFont = getSignatureFontById(signatureFont);

  useEffect(() => {
    onChange({
      drawnDataUrl,
      initialsDrawnDataUrl,
      initialsText,
      mode,
      signatureFont,
      signatureText,
    });
  }, [
    drawnDataUrl,
    initialsDrawnDataUrl,
    initialsText,
    mode,
    onChange,
    signatureFont,
    signatureText,
  ]);

  useEffect(() => {
    if (mode !== "drawn") {
      return;
    }

    const setupCanvas = (
      canvas: HTMLCanvasElement | null,
      height: number,
      savedUrl: string | null,
      strokeRef: React.MutableRefObject<boolean>,
    ) => {
      if (!canvas) {
        return;
      }

      const ratio = Math.min(window.devicePixelRatio || 2, 3);
      const width = canvas.clientWidth || (height < 120 ? 220 : 420);
      canvas.width = Math.floor(width * ratio);
      canvas.height = Math.floor(height * ratio);

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        return;
      }

      ctx.scale(ratio, ratio);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = "#0F172A";

      if (savedUrl) {
        const img = new window.Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, width, height);
          strokeRef.current = true;
        };
        img.src = savedUrl;
      }
    };

    setupCanvas(canvasRef.current, 144, initialDrawnDataUrl, hasStrokeRef);
    if (hasInitialsFields) {
      setupCanvas(
        initialsCanvasRef.current,
        104,
        initialInitialsDrawnDataUrl,
        hasInitialsStrokeRef,
      );
    }
  }, [hasInitialsFields, initialDrawnDataUrl, initialInitialsDrawnDataUrl, mode]);

  function getPointerPosition(
    canvas: HTMLCanvasElement,
    event: React.PointerEvent<HTMLCanvasElement>,
  ) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled) {
      return;
    }
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      return;
    }

    canvas.setPointerCapture(event.pointerId);
    const { x, y } = getPointerPosition(canvas, event);
    isDrawingRef.current = true;
    hasStrokeRef.current = true;
    ctx.beginPath();
    ctx.moveTo(x, y);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!isDrawingRef.current || disabled) {
      return;
    }
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      return;
    }

    const { x, y } = getPointerPosition(canvas, event);
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  function handlePointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!isDrawingRef.current) {
      return;
    }
    isDrawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer already released
    }

    if (hasStrokeRef.current) {
      setDrawnDataUrl(canvas.toDataURL("image/png"));
    }
  }

  function handleClearCanvas() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    hasStrokeRef.current = false;
    setDrawnDataUrl(null);
  }

  function handleInitialsPointerDown(
    event: React.PointerEvent<HTMLCanvasElement>,
  ) {
    if (disabled) {
      return;
    }
    const canvas = initialsCanvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      return;
    }

    canvas.setPointerCapture(event.pointerId);
    const { x, y } = getPointerPosition(canvas, event);
    isDrawingInitialsRef.current = true;
    hasInitialsStrokeRef.current = true;
    ctx.beginPath();
    ctx.moveTo(x, y);
  }

  function handleInitialsPointerMove(
    event: React.PointerEvent<HTMLCanvasElement>,
  ) {
    if (!isDrawingInitialsRef.current || disabled) {
      return;
    }
    const canvas = initialsCanvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      return;
    }

    const { x, y } = getPointerPosition(canvas, event);
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  function handleInitialsPointerUp(
    event: React.PointerEvent<HTMLCanvasElement>,
  ) {
    if (!isDrawingInitialsRef.current) {
      return;
    }
    isDrawingInitialsRef.current = false;
    const canvas = initialsCanvasRef.current;
    if (!canvas) {
      return;
    }

    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer already released
    }

    if (hasInitialsStrokeRef.current) {
      setInitialsDrawnDataUrl(canvas.toDataURL("image/png"));
    }
  }

  function handleClearInitialsCanvas() {
    const canvas = initialsCanvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    hasInitialsStrokeRef.current = false;
    setInitialsDrawnDataUrl(null);
  }

  return (
    <div className="space-y-3">
      {/* Seletor segmentado Digitar / Desenhar */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wider text-(--tertiary)">
          Estilo da assinatura
        </p>
        <div
          className="inline-flex rounded-xl border border-(--border) bg-(--surface) p-1"
          role="tablist"
        >
          <button
            aria-selected={mode === "typed"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition",
              mode === "typed"
                ? "bg-white text-(--fg) shadow-xs"
                : "text-(--secondary) hover:text-(--fg)",
            )}
            disabled={disabled}
            onClick={() => setMode("typed")}
            role="tab"
            type="button"
          >
            <KeyboardIcon className="h-3.5 w-3.5" />
            Digitar
          </button>
          <button
            aria-selected={mode === "drawn"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition",
              mode === "drawn"
                ? "bg-white text-(--fg) shadow-xs"
                : "text-(--secondary) hover:text-(--fg)",
            )}
            disabled={disabled}
            onClick={() => setMode("drawn")}
            role="tab"
            type="button"
          >
            <PenToolIcon className="h-3.5 w-3.5" />
            Desenhar
          </button>
        </div>
      </div>

      {mode === "typed" ? (
        <div className="space-y-3">
          <div
            className={
              hasInitialsFields
                ? "grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_136px]"
                : undefined
            }
          >
            <div>
              <label
                className="mb-1 block text-xs font-semibold text-(--secondary)"
                htmlFor="typed-signature-input"
              >
                Nome exibido na assinatura
              </label>
              <input
                className="w-full rounded-xl border border-(--border) bg-white px-3 py-2 text-sm text-(--fg) outline-none transition focus:border-(--accent)"
                disabled={disabled}
                id="typed-signature-input"
                maxLength={120}
                onChange={(event) => setSignatureText(event.target.value)}
                placeholder="Digite seu nome completo"
                type="text"
                value={signatureText}
              />
            </div>

            {hasInitialsFields ? (
              <div>
                <label
                  className="mb-1 block text-xs font-semibold text-(--secondary)"
                  htmlFor="typed-initials-input"
                >
                  Rubrica (iniciais)
                </label>
                <input
                  className="w-full rounded-xl border border-(--border) bg-white px-3 py-2 text-sm font-semibold uppercase tracking-wide text-(--fg) outline-none transition focus:border-(--accent)"
                  disabled={disabled}
                  id="typed-initials-input"
                  maxLength={8}
                  onChange={(event) =>
                    setInitialsText(
                      event.target.value
                        .replace(/\s+/g, "")
                        .toLocaleUpperCase("pt-BR")
                        .slice(0, 8),
                    )
                  }
                  placeholder={defaultInitials || "INICIAIS"}
                  type="text"
                  value={initialsText}
                />
              </div>
            ) : null}
          </div>

          {/* Pré-visualização principal simulando a linha de assinatura (sem truncar) */}
          <div
            className={
              hasInitialsFields
                ? "grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_148px]"
                : undefined
            }
          >
            <div className="rounded-xl border border-(--border) bg-slate-50/70 px-4 py-4 text-center">
              <AutoFitSignaturePreview
                baseFontSize={
                  activeFont.id === "great-vibes" || activeFont.id === "allura"
                    ? 42
                    : 36
                }
                className="min-h-[56px]"
                fontFamily={`var(${activeFont.cssVar}), "${activeFont.fontFamily}", cursive`}
                fontWeight={activeFont.weight}
                minScale={0.35}
                text={signatureText.trim() || formattedDefaultName}
              />
              <div className="mx-auto mt-2 h-px w-4/5 bg-slate-300" />
              <p className="mt-1.5 text-[0.7rem] font-medium text-(--tertiary)">
                Fonte selecionada: {activeFont.label}
              </p>
            </div>

            {hasInitialsFields ? (
              <div className="flex flex-col justify-between rounded-xl border border-(--border) bg-slate-50/70 px-3 py-4 text-center">
                <AutoFitSignaturePreview
                  baseFontSize={
                    activeFont.id === "great-vibes" || activeFont.id === "allura"
                      ? 40
                      : 34
                  }
                  className="min-h-[56px]"
                  fontFamily={`var(${activeFont.cssVar}), "${activeFont.fontFamily}", cursive`}
                  fontWeight={activeFont.weight}
                  minScale={0.45}
                  text={initialsText.trim() || defaultInitials}
                />
                <div>
                  <div className="mx-auto mt-2 h-px w-4/5 bg-slate-300" />
                  <p className="mt-1.5 text-[0.7rem] font-medium text-(--tertiary)">
                    Rubrica
                  </p>
                </div>
              </div>
            ) : null}
          </div>

          {/* Grade de 5 fontes cursivas */}
          <div className="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2">
            {SIGNATURE_FONTS.map((font) => {
              const selected = font.id === signatureFont;
              const cardSample = getCardPreviewSignatureName(
                signatureText.trim() || formattedDefaultName,
              );
              return (
                <button
                  className={cn(
                    "flex flex-col items-start rounded-xl border bg-white px-3 py-2.5 text-left transition",
                    selected
                      ? "ring-2"
                      : "border-(--border) hover:border-slate-300 hover:bg-slate-50/60",
                  )}
                  disabled={disabled}
                  key={font.id}
                  onClick={() => setSignatureFont(font.id)}
                  style={
                    selected
                      ? {
                          borderColor: brandHex,
                          boxShadow: `0 0 0 1px ${brandHex}`,
                        }
                      : undefined
                  }
                  type="button"
                >
                  <AutoFitSignaturePreview
                    baseFontSize={
                      font.id === "great-vibes" || font.id === "allura"
                        ? 26
                        : 22
                    }
                    className="min-h-[34px] justify-start"
                    fontFamily={`var(${font.cssVar}), "${font.fontFamily}", cursive`}
                    fontWeight={font.weight}
                    minScale={0.55}
                    text={cardSample}
                  />
                  <span className="mt-1 text-[0.68rem] font-semibold text-(--tertiary)">
                    {font.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            {hasInitialsFields ? (
              <p className="text-xs font-semibold text-(--secondary)">
                Assinatura completa
              </p>
            ) : null}
            <div className="relative overflow-hidden rounded-xl border border-dashed border-slate-300 bg-white">
              <canvas
                className="block h-36 w-full cursor-crosshair touch-none"
                onPointerCancel={handlePointerUp}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                ref={canvasRef}
              />
              {!drawnDataUrl ? (
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-medium text-slate-400">
                  Desenhe sua assinatura aqui com o dedo ou mouse
                </span>
              ) : null}
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-(--tertiary)">
                Traço salvo em alta resolução
              </span>
              <button
                className="inline-flex items-center gap-1 rounded-lg border border-(--border) bg-white px-2.5 py-1 text-xs font-medium text-(--fg) transition hover:bg-(--surface) disabled:opacity-50"
                disabled={disabled || !drawnDataUrl}
                onClick={handleClearCanvas}
                type="button"
              >
                <EraserIcon className="h-3.5 w-3.5" />
                Limpar
              </button>
            </div>
          </div>

          {hasInitialsFields ? (
            <div className="space-y-2 border-t border-(--border) pt-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-(--secondary)">
                  Rubrica (desenhe suas iniciais separadamente)
                </p>
                <button
                  className="inline-flex items-center gap-1 rounded-lg border border-(--border) bg-white px-2.5 py-1 text-xs font-medium text-(--fg) transition hover:bg-(--surface) disabled:opacity-50"
                  disabled={disabled || !initialsDrawnDataUrl}
                  onClick={handleClearInitialsCanvas}
                  type="button"
                >
                  <EraserIcon className="h-3.5 w-3.5" />
                  Limpar rubrica
                </button>
              </div>
              <div className="relative mx-auto max-w-[260px] overflow-hidden rounded-xl border border-dashed border-slate-300 bg-white">
                <canvas
                  className="block h-[104px] w-full cursor-crosshair touch-none"
                  onPointerCancel={handleInitialsPointerUp}
                  onPointerDown={handleInitialsPointerDown}
                  onPointerMove={handleInitialsPointerMove}
                  onPointerUp={handleInitialsPointerUp}
                  ref={initialsCanvasRef}
                />
                {!initialsDrawnDataUrl ? (
                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center px-3 text-center text-xs font-medium text-slate-400">
                    Desenhe sua rubrica ({defaultInitials})
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
