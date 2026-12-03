export type PageDimension = {
  heightPt: number;
  pageNumber: number;
  widthPt: number;
};

export type ReplicableField = {
  groupId?: string;
  height: number;
  id: string;
  label?: string;
  options?: string[];
  page: number;
  replicaGroupId?: string;
  required: boolean;
  signerId: string;
  type: string;
  width: number;
  x: number;
  y: number;
};

export type PageRangeParseResult = {
  error?: string;
  pages: number[];
};

/**
 * Parses a human-friendly page range string such as `"1-4, 6, 8-10"`
 * into a sorted, deduplicated list of 1-based page numbers within `[1, totalPages]`.
 */
export function parsePageRange(
  input: string,
  totalPages: number,
): PageRangeParseResult {
  const trimmed = input.trim();

  if (!trimmed) {
    return {
      error: "Informe ao menos uma página ou intervalo (ex.: 1-4, 6).",
      pages: [],
    };
  }

  if (totalPages < 1) {
    return { error: "Documento sem páginas válidas.", pages: [] };
  }

  const pageSet = new Set<number>();
  const parts = trimmed.split(",");

  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) {
      continue;
    }

    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    if (rangeMatch) {
      const start = Number.parseInt(rangeMatch[1]!, 10);
      const end = Number.parseInt(rangeMatch[2]!, 10);

      if (start > end) {
        return {
          error: `Intervalo inválido "${part}": a página inicial deve ser menor ou igual à final.`,
          pages: [],
        };
      }

      if (start < 1 || end > totalPages) {
        return {
          error: `Intervalo "${part}" fora do limite do documento (1 a ${totalPages}).`,
          pages: [],
        };
      }

      for (let p = start; p <= end; p += 1) {
        pageSet.add(p);
      }
      continue;
    }

    const singleMatch = /^(\d+)$/.exec(part);
    if (singleMatch) {
      const pageNum = Number.parseInt(singleMatch[1]!, 10);
      if (pageNum < 1 || pageNum > totalPages) {
        return {
          error: `Página ${pageNum} fora do limite do documento (1 a ${totalPages}).`,
          pages: [],
        };
      }
      pageSet.add(pageNum);
      continue;
    }

    return {
      error: `Formato inválido em "${part}". Use números e intervalos como "1-4, 6".`,
      pages: [],
    };
  }

  const pages = Array.from(pageSet).sort((a, b) => a - b);
  if (pages.length === 0) {
    return { error: "Nenhuma página válida informada.", pages: [] };
  }

  return { pages };
}

/**
 * Clamps normalized [0..1] field geometry onto a target page, preserving
 * physical size proportions when moving between portrait and landscape pages
 * while guaranteeing the field stays strictly inside the visible page bounds.
 */
export function clampFieldRectForPage(
  sourceRect: { height: number; width: number; x: number; y: number },
  sourcePage?: PageDimension,
  targetPage?: PageDimension,
): { height: number; width: number; x: number; y: number } {
  let width = sourceRect.width;
  let height = sourceRect.height;

  if (
    sourcePage &&
    targetPage &&
    sourcePage.widthPt > 0 &&
    sourcePage.heightPt > 0 &&
    targetPage.widthPt > 0 &&
    targetPage.heightPt > 0
  ) {
    const physicalWidth = sourceRect.width * sourcePage.widthPt;
    const physicalHeight = sourceRect.height * sourcePage.heightPt;
    width = physicalWidth / targetPage.widthPt;
    height = physicalHeight / targetPage.heightPt;
  }

  width = Math.min(0.96, Math.max(0.02, width));
  height = Math.min(0.96, Math.max(0.02, height));

  const x = Math.min(Math.max(0, sourceRect.x), Math.max(0, 1 - width));
  const y = Math.min(Math.max(0, sourceRect.y), Math.max(0, 1 - height));

  return { height, width, x, y };
}

function generateUuid(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `rg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Generates independent replicated field copies on `targetPages` sharing a
 * `replicaGroupId` with `sourceField`.
 */
export function generateReplicatedFields<T extends ReplicableField>(
  sourceField: T,
  targetPages: readonly number[],
  pageDimensionsMap: ReadonlyMap<number, PageDimension>,
  options: {
    avoidDuplicates?: boolean;
    existingFields?: readonly T[];
  } = {},
): {
  createdFields: T[];
  replicaGroupId: string;
  skippedPages: number[];
} {
  const replicaGroupId = sourceField.replicaGroupId ?? generateUuid();
  const avoidDuplicates = options.avoidDuplicates ?? true;
  const existingFields = options.existingFields ?? [];
  const sourceDim = pageDimensionsMap.get(sourceField.page);

  const createdFields: T[] = [];
  const skippedPages: number[] = [];

  for (const pageNumber of targetPages) {
    if (pageNumber === sourceField.page) {
      continue;
    }

    const targetDim = pageDimensionsMap.get(pageNumber);
    const clamped = clampFieldRectForPage(
      {
        height: sourceField.height,
        width: sourceField.width,
        x: sourceField.x,
        y: sourceField.y,
      },
      sourceDim,
      targetDim,
    );

    if (avoidDuplicates) {
      const hasNearbyDuplicate = existingFields.some(
        (existing) =>
          existing.page === pageNumber &&
          existing.signerId === sourceField.signerId &&
          existing.type === sourceField.type &&
          Math.abs(existing.x - clamped.x) < 0.035 &&
          Math.abs(existing.y - clamped.y) < 0.035,
      );

      if (hasNearbyDuplicate) {
        skippedPages.push(pageNumber);
        continue;
      }
    }

    createdFields.push({
      ...sourceField,
      height: clamped.height,
      id: generateUuid(),
      page: pageNumber,
      replicaGroupId,
      width: clamped.width,
      x: clamped.x,
      y: clamped.y,
    });
  }

  return {
    createdFields,
    replicaGroupId,
    skippedPages,
  };
}

/**
 * Synchronizes position and size of `sourceField` across all other fields
 * belonging to the same `replicaGroupId`, clamping per page dimensions.
 */
export function syncReplicaGroupGeometry<T extends ReplicableField>(
  fields: readonly T[],
  sourceField: T,
  pageDimensionsMap: ReadonlyMap<number, PageDimension>,
): T[] {
  if (!sourceField.replicaGroupId) {
    return [...fields];
  }

  const sourceDim = pageDimensionsMap.get(sourceField.page);

  return fields.map((field) => {
    if (
      field.id === sourceField.id ||
      field.replicaGroupId !== sourceField.replicaGroupId
    ) {
      return field;
    }

    const targetDim = pageDimensionsMap.get(field.page);
    const clamped = clampFieldRectForPage(
      {
        height: sourceField.height,
        width: sourceField.width,
        x: sourceField.x,
        y: sourceField.y,
      },
      sourceDim,
      targetDim,
    );

    return {
      ...field,
      height: clamped.height,
      width: clamped.width,
      x: clamped.x,
      y: clamped.y,
    };
  });
}
