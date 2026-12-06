import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export type PdfAnchorMatch = {
  /** Height of the matched anchor text in PDF points. */
  anchorHeightPt: number;
  /** Width of the matched anchor text in PDF points. */
  anchorWidthPt: number;
  /** 1-based page number where the anchor was found. */
  pageNumber: number;
  /** Displayed page height in PDF points (respecting rotation and viewBox). */
  pageHeight: number;
  /** Displayed page width in PDF points (respecting rotation and viewBox). */
  pageWidth: number;
  /** Requested anchor tag string. */
  tag: string;
  /** Normalized top-left X coordinate in [0, 1] (SignuDoc field coordinate system). */
  x: number;
  /** Displayed top-left X coordinate in PDF points. */
  xPt: number;
  /** Normalized top-left Y coordinate in [0, 1] (SignuDoc field coordinate system). */
  y: number;
  /** Displayed baseline Y coordinate from top-left in PDF points. */
  yPt: number;
};

export type DynamicPdfAnchorMatch = PdfAnchorMatch & {
  /** Uppercase prefix before the first `_` (e.g. `ASS`, `RUB`, `DAT`, `NOM`, `CPF`, `TXT`, `CHK`). */
  prefix: string;
  /** Uppercase signer role after the first `_` (e.g. `COLABORADOR`, `RH`, `GESTOR`). */
  role: string;
};

const DYNAMIC_ANCHOR_REGEX = /\[\[([A-Z0-9]+)_([A-Z0-9_]+)\]\]/gi;

export type ExtractPdfAnchorOptions = {
  /** Default: true (case-insensitive search with trim). */
  caseInsensitive?: boolean;
  /** Vertical tolerance in PDF points to group fragmented TextItems into the same visual line. Default: 3. */
  lineTolerancePt?: number;
};

export type AnchorMatchMode = "all" | "first" | "last";

export type ComputedAnchorFieldRect = {
  height: number;
  pageNumber: number;
  width: number;
  x: number;
  y: number;
};

type VisualTextItem = {
  height: number;
  str: string;
  vx: number;
  vy: number;
  width: number;
};

type VisualLine = {
  items: VisualTextItem[];
  vy: number;
};

type CharSourceMap = {
  charIndex: number;
  item: VisualTextItem;
};

const DEFAULT_ANCHOR_BOX_WIDTH_PT = 180;
const DEFAULT_ANCHOR_BOX_HEIGHT_PT = 48;

let pdfjsConfigured = false;

async function loadPdfJsServer() {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");

  if (!pdfjsConfigured) {
    try {
      const workerPath = path.join(
        process.cwd(),
        "node_modules",
        "pdfjs-dist",
        "legacy",
        "build",
        "pdf.worker.mjs",
      );
      if (existsSync(workerPath)) {
        pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(workerPath).href;
      }
    } catch {
      // Fallback: let pdfjs run without explicit workerSrc
    }
    pdfjsConfigured = true;
  }

  return pdfjs;
}

/**
 * Extracts anchor tag matches from a PDF buffer using `pdfjs-dist` legacy build
 * (Node.js server-side safe, no browser DOM/DOMMatrix dependency).
 *
 * Reconstructs fragmented TextItems (common in TOTVS RM / DevExpress PDFs)
 * by grouping items on the same visual line within `lineTolerancePt` and sorting
 * left-to-right, then maps coordinates into SignuDoc's normalized [0..1] top-left system.
 */
export async function extractPdfAnchorMatches(
  pdfBuffer: Buffer | Uint8Array,
  anchors: readonly string[],
  options: ExtractPdfAnchorOptions = {},
): Promise<PdfAnchorMatch[]> {
  const cleanedAnchors = Array.from(
    new Set(anchors.map((a) => a.trim()).filter(Boolean)),
  );

  if (cleanedAnchors.length === 0) {
    return [];
  }

  const caseInsensitive = options.caseInsensitive ?? true;
  const lineTolerancePt = options.lineTolerancePt ?? 3;
  const anchorsHaveSpaces = cleanedAnchors.some((a) => /\s/.test(a));

  const pdfjs = await loadPdfJsServer();
  // Always copy into a fresh Uint8Array because pdfjs may transfer/detach the underlying buffer.
  const data = new Uint8Array(pdfBuffer);
  const loadingTask = pdfjs.getDocument({
    data,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  const matches: PdfAnchorMatch[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= pdfDoc.numPages; pageNumber += 1) {
      const page = await pdfDoc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const pageWidth = viewport.width;
      const pageHeight = viewport.height;

      if (pageWidth <= 0 || pageHeight <= 0) {
        continue;
      }

      const textContent = await page.getTextContent();
      const visualItems: VisualTextItem[] = [];

      for (const rawItem of textContent.items) {
        if (
          !("str" in rawItem) ||
          typeof rawItem.str !== "string" ||
          rawItem.str.length === 0
        ) {
          continue;
        }

        // pdfjs-dist often emits synthetic whitespace-only TextItems between
        // adjacent drawText fragments (common in TOTVS RM / DevExpress PDFs).
        if (!anchorsHaveSpaces && rawItem.str.trim().length === 0) {
          continue;
        }

        const transform = rawItem.transform as number[];
        const tx = transform[4] ?? 0;
        const ty = transform[5] ?? 0;
        const [vx = 0, vy = 0] = viewport.convertToViewportPoint(tx, ty);
        const fontHeight =
          Math.abs(rawItem.height || 0) ||
          Math.hypot(transform[2] ?? 0, transform[3] ?? 0) ||
          10;
        const itemWidth = Math.abs(rawItem.width || 0);

        visualItems.push({
          height: fontHeight,
          str: rawItem.str,
          vx,
          vy,
          width: itemWidth,
        });
      }

      // Group into visual lines by baseline Y within tolerance
      const lines: VisualLine[] = [];
      for (const item of visualItems) {
        const existingLine = lines.find(
          (line) => Math.abs(line.vy - item.vy) <= lineTolerancePt,
        );
        if (existingLine) {
          existingLine.items.push(item);
        } else {
          lines.push({ items: [item], vy: item.vy });
        }
      }

      // Sort lines top-to-bottom, and items inside each line left-to-right
      lines.sort((a, b) => a.vy - b.vy);

      for (const line of lines) {
        line.items.sort((a, b) => a.vx - b.vx);

        let fullText = "";
        const charMap: CharSourceMap[] = [];

        for (const item of line.items) {
          for (let i = 0; i < item.str.length; i += 1) {
            fullText += item.str[i];
            charMap.push({ charIndex: i, item });
          }
        }

        const searchableLine = caseInsensitive
          ? fullText.toLowerCase()
          : fullText;

        for (const anchorTag of cleanedAnchors) {
          const needle = caseInsensitive ? anchorTag.toLowerCase() : anchorTag;
          let searchFrom = 0;

          while (searchFrom < searchableLine.length) {
            const foundIdx = searchableLine.indexOf(needle, searchFrom);
            if (foundIdx === -1) {
              break;
            }

            const endIdx = foundIdx + needle.length - 1;
            const startEntry = charMap[foundIdx];
            const endEntry = charMap[endIdx];

            if (startEntry && endEntry) {
              const startFraction =
                startEntry.item.str.length > 0
                  ? startEntry.charIndex / startEntry.item.str.length
                  : 0;
              const endFraction =
                endEntry.item.str.length > 0
                  ? (endEntry.charIndex + 1) / endEntry.item.str.length
                  : 1;

              const startXPt =
                startEntry.item.vx + startFraction * startEntry.item.width;
              const endXPt =
                endEntry.item.vx + endFraction * endEntry.item.width;
              const anchorWidthPt = Math.max(1, endXPt - startXPt);
              const anchorHeightPt = Math.max(
                startEntry.item.height,
                endEntry.item.height,
                10,
              );
              const baselineYPt = startEntry.item.vy;
              const topYPt = Math.max(0, baselineYPt - anchorHeightPt);

              matches.push({
                anchorHeightPt,
                anchorWidthPt,
                pageHeight,
                pageNumber,
                pageWidth,
                tag: anchorTag,
                x: Math.min(1, Math.max(0, startXPt / pageWidth)),
                xPt: startXPt,
                y: Math.min(1, Math.max(0, topYPt / pageHeight)),
                yPt: baselineYPt,
              });
            }

            searchFrom = foundIdx + needle.length;
          }
        }
      }
    }
  } finally {
    await pdfDoc.destroy().catch(() => undefined);
  }

  return matches;
}

/**
 * Scans every page of a PDF buffer using `pdfjs-dist` (`isEvalSupported: false`),
 * grouping fragmented TextItems on the same baseline within `lineTolerancePt`
 * and matching dynamic anchor tags `[[PREFIXO_PAPEL]]` via regex.
 */
export async function scanPdfDynamicAnchors(
  pdfBuffer: Buffer | Uint8Array,
  options: ExtractPdfAnchorOptions = {},
): Promise<DynamicPdfAnchorMatch[]> {
  const lineTolerancePt = options.lineTolerancePt ?? 3;
  const pdfjs = await loadPdfJsServer();
  const data = new Uint8Array(pdfBuffer);
  const loadingTask = pdfjs.getDocument({
    data,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  const matches: DynamicPdfAnchorMatch[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= pdfDoc.numPages; pageNumber += 1) {
      const page = await pdfDoc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const pageWidth = viewport.width;
      const pageHeight = viewport.height;

      if (pageWidth <= 0 || pageHeight <= 0) {
        continue;
      }

      const textContent = await page.getTextContent();
      const visualItems: VisualTextItem[] = [];

      for (const rawItem of textContent.items) {
        if (!("str" in rawItem) || typeof rawItem.str !== "string" || !rawItem.str) {
          continue;
        }
        const tx = pdfjs.Util.transform(viewport.transform, rawItem.transform);
        const vx = tx[4] ?? 0;
        const vy = tx[5] ?? 0;
        const fontHeight = Math.hypot(tx[2] ?? 0, tx[3] ?? 0) || rawItem.height || 10;
        const itemWidth =
          typeof rawItem.width === "number" && rawItem.width > 0
            ? rawItem.width
            : Math.max(1, rawItem.str.length * fontHeight * 0.5);

        visualItems.push({
          height: fontHeight,
          str: rawItem.str,
          vx,
          vy,
          width: itemWidth,
        });
      }

      const lines: VisualLine[] = [];
      for (const item of visualItems) {
        let targetLine: VisualLine | undefined;
        for (const line of lines) {
          if (Math.abs(line.vy - item.vy) <= lineTolerancePt) {
            targetLine = line;
            break;
          }
        }
        if (targetLine) {
          targetLine.items.push(item);
        } else {
          lines.push({ items: [item], vy: item.vy });
        }
      }

      for (const line of lines) {
        line.items.sort((a, b) => a.vx - b.vx);

        let fullText = "";
        const charMap: CharSourceMap[] = [];

        for (const item of line.items) {
          for (let ci = 0; ci < item.str.length; ci += 1) {
            const ch = item.str[ci]!;
            if (/\s/.test(ch)) {
              continue;
            }
            fullText += ch;
            charMap.push({ charIndex: ci, item });
          }
        }

        if (!fullText) {
          continue;
        }

        DYNAMIC_ANCHOR_REGEX.lastIndex = 0;
        let execMatch: RegExpExecArray | null;
        while ((execMatch = DYNAMIC_ANCHOR_REGEX.exec(fullText)) !== null) {
          const fullTag = execMatch[0];
          const prefix = (execMatch[1] ?? "").toUpperCase();
          const role = (execMatch[2] ?? "").toUpperCase();
          const startIdx = execMatch.index;
          const endIdx = startIdx + fullTag.length - 1;
          const startEntry = charMap[startIdx];
          const endEntry = charMap[endIdx];

          if (startEntry && endEntry && prefix && role) {
            const startFraction =
              startEntry.item.str.length > 0
                ? startEntry.charIndex / startEntry.item.str.length
                : 0;
            const endFraction =
              endEntry.item.str.length > 0
                ? (endEntry.charIndex + 1) / endEntry.item.str.length
                : 1;

            const startXPt =
              startEntry.item.vx + startFraction * startEntry.item.width;
            const endXPt =
              endEntry.item.vx + endFraction * endEntry.item.width;
            const anchorWidthPt = Math.max(1, endXPt - startXPt);
            const anchorHeightPt = Math.max(
              startEntry.item.height,
              endEntry.item.height,
              10,
            );
            const baselineYPt = startEntry.item.vy;
            const topYPt = Math.max(0, baselineYPt - anchorHeightPt);

            matches.push({
              anchorHeightPt,
              anchorWidthPt,
              pageHeight,
              pageNumber,
              pageWidth,
              prefix,
              role,
              tag: fullTag.toUpperCase(),
              x: Math.min(1, Math.max(0, startXPt / pageWidth)),
              xPt: startXPt,
              y: Math.min(1, Math.max(0, topYPt / pageHeight)),
              yPt: baselineYPt,
            });
          }
        }
      }
    }
  } finally {
    await pdfDoc.destroy().catch(() => undefined);
  }

  return matches;
}

/**
 * Selects matches for a given anchor tag according to `matchMode` ("first" | "last" | "all").
 */
export function selectAnchorMatches(
  allMatches: readonly PdfAnchorMatch[],
  anchorTag: string,
  matchMode: AnchorMatchMode = "last",
): PdfAnchorMatch[] {
  const normalizedTarget = anchorTag.trim().toLowerCase();
  const matching = allMatches.filter(
    (m) => m.tag.trim().toLowerCase() === normalizedTarget,
  );

  if (matching.length === 0) {
    return [];
  }

  if (matchMode === "first") {
    return [matching[0]!];
  }

  if (matchMode === "last") {
    return [matching[matching.length - 1]!];
  }

  return matching;
}

/**
 * Computes the clamped normalized [0..1] SignuDoc field rectangle centered over
 * an anchor match, applying optional `xOffset` and `yOffset` (in PDF points).
 *
 * `width` and `height` default to 180pt x 48pt; if values <= 1 are passed,
 * they are treated as already normalized ratios.
 */
export function computeAnchorFieldRect(
  match: PdfAnchorMatch,
  options: {
    height?: number;
    width?: number;
    xOffset?: number;
    yOffset?: number;
  } = {},
): ComputedAnchorFieldRect {
  const rawWidth = options.width ?? DEFAULT_ANCHOR_BOX_WIDTH_PT;
  const rawHeight = options.height ?? DEFAULT_ANCHOR_BOX_HEIGHT_PT;
  const widthPt = rawWidth <= 1 ? rawWidth * match.pageWidth : rawWidth;
  const heightPt = rawHeight <= 1 ? rawHeight * match.pageHeight : rawHeight;
  const xOffsetPt = options.xOffset ?? 0;
  const yOffsetPt = options.yOffset ?? 0;

  const clampedWidthPt = Math.min(widthPt, match.pageWidth);
  const clampedHeightPt = Math.min(heightPt, match.pageHeight);

  // Center horizontally over the anchor text and align vertically centered on the anchor line
  const anchorCenterXPt = match.xPt + match.anchorWidthPt / 2;
  const anchorCenterYPt = match.yPt - match.anchorHeightPt / 2;

  const rawBoxXPt = anchorCenterXPt - clampedWidthPt / 2 + xOffsetPt;
  const rawBoxYPt = anchorCenterYPt - clampedHeightPt / 2 + yOffsetPt;

  const boxXPt = Math.min(
    Math.max(0, rawBoxXPt),
    Math.max(0, match.pageWidth - clampedWidthPt),
  );
  const boxYPt = Math.min(
    Math.max(0, rawBoxYPt),
    Math.max(0, match.pageHeight - clampedHeightPt),
  );

  return {
    height: Math.min(1, Math.max(0.01, clampedHeightPt / match.pageHeight)),
    pageNumber: match.pageNumber,
    width: Math.min(1, Math.max(0.01, clampedWidthPt / match.pageWidth)),
    x: Math.min(1, Math.max(0, boxXPt / match.pageWidth)),
    y: Math.min(1, Math.max(0, boxYPt / match.pageHeight)),
  };
}
