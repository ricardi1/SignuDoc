// Dynamic in-memory diagonal watermark for unfinished envelope PDFs.
// Never mutates the original file stored in Vercel Blob / local storage, and
// is never applied to completed PAdES-sealed PDFs or audit certificates.

import { degrees, PDFDocument, rgb, StandardFonts } from "pdf-lib";

const DEFAULT_WATERMARK_TEXT = "AGUARDANDO ASSINATURA";

export async function applyPendingWatermark(
  pdfBytes: Uint8Array,
  text = DEFAULT_WATERMARK_TEXT,
): Promise<Uint8Array> {
  try {
    const pdfDoc = await PDFDocument.load(pdfBytes, {
      ignoreEncryption: true,
    });
    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const angleRad = Math.PI / 4;
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);

    for (const page of pdfDoc.getPages()) {
      const { height, width } = page.getSize();
      const diagonal = Math.hypot(width, height);
      let fontSize = Math.max(18, Math.min(54, Math.min(width, height) * 0.085));
      let textWidth = font.widthOfTextAtSize(text, fontSize);
      const maxTextWidth = diagonal * 0.7;

      if (textWidth > maxTextWidth && textWidth > 0) {
        fontSize = Math.max(12, fontSize * (maxTextWidth / textWidth));
        textWidth = font.widthOfTextAtSize(text, fontSize);
      }

      const x = width / 2 - (textWidth / 2) * cos + (fontSize / 3) * sin;
      const y = height / 2 - (textWidth / 2) * sin - (fontSize / 3) * cos;

      page.drawText(text, {
        color: rgb(0.45, 0.45, 0.5),
        font,
        opacity: 0.18,
        rotate: degrees(45),
        size: fontSize,
        x,
        y,
      });
    }

    return await pdfDoc.save();
  } catch (error) {
    console.error(
      "[PDF Watermark] Falha ao aplicar marca d'água em memória; servindo PDF original:",
      error,
    );
    return pdfBytes;
  }
}
