// Client-side multi-PDF merging using pdf-lib.

import { PDFDocument } from "pdf-lib";

/**
 * Merges one or more PDF files in the given order into a single consolidated
 * PDF File. Preserves each page's original size and orientation (e.g., mixed
 * portrait and landscape pages).
 *
 * When a single file is passed, it is returned untouched.
 */
export async function mergePdfFiles(files: readonly File[]): Promise<File> {
  if (files.length === 0) {
    throw new Error("Selecione pelo menos um arquivo PDF.");
  }

  if (files.length === 1) {
    return files[0]!;
  }

  const mergedPdf = await PDFDocument.create();

  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let sourcePdf: PDFDocument;

    try {
      sourcePdf = await PDFDocument.load(bytes);
    } catch {
      throw new Error(
        `Não foi possível ler o arquivo "${file.name}". Verifique se ele é um PDF válido e não está protegido por senha.`,
      );
    }

    const copiedPages = await mergedPdf.copyPages(
      sourcePdf,
      sourcePdf.getPageIndices(),
    );

    for (const page of copiedPages) {
      mergedPdf.addPage(page);
    }
  }

  const mergedBytes = await mergedPdf.save();
  const primaryName = files[0]!.name;

  return new File([mergedBytes.slice().buffer as ArrayBuffer], primaryName, {
    type: "application/pdf",
  });
}
