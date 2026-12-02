import assert from "node:assert/strict";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";

import {
  computeAnchorFieldRect,
  extractPdfAnchorMatches,
  selectAnchorMatches,
} from "../src/lib/pdf-anchors.ts";

async function main() {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  // Page 1 (A4: 595 x 842 pt)
  const page1 = pdfDoc.addPage([595, 842]);
  page1.drawText("Contrato Educacional - Página 1", {
    color: rgb(0, 0, 0),
    font,
    size: 14,
    x: 50,
    y: 780,
  });

  // White (invisible) anchor tag for Aluno on Page 1
  page1.drawText("[[ASS_ALUNO]]", {
    color: rgb(1, 1, 1),
    font,
    size: 10,
    x: 100,
    y: 200,
  });

  // Fragmented anchor tag (simulating TOTVS RM / DevExpress PDF split)
  page1.drawText("[[", { color: rgb(1, 1, 1), font, size: 10, x: 450, y: 100 });
  page1.drawText("RUB_", { color: rgb(1, 1, 1), font, size: 10, x: 458, y: 100.5 });
  page1.drawText("ALUNO]]", { color: rgb(1, 1, 1), font, size: 10, x: 484, y: 99.8 });

  // Page 2 (A4: 595 x 842 pt)
  const page2 = pdfDoc.addPage([595, 842]);
  page2.drawText("Contrato Educacional - Página 2", {
    color: rgb(0, 0, 0),
    font,
    size: 14,
    x: 50,
    y: 780,
  });

  // White (invisible) anchor tag for Responsável Financeiro on Page 2
  page2.drawText("[[ASS_RF]]", {
    color: rgb(1, 1, 1),
    font,
    size: 10,
    x: 320,
    y: 150,
  });

  // Second occurrence of [[RUB_ALUNO]] on Page 2
  page2.drawText("[[rub_aluno]]", {
    color: rgb(1, 1, 1),
    font,
    size: 10,
    x: 450,
    y: 100,
  });

  const pdfBytes = await pdfDoc.save();

  const matches = await extractPdfAnchorMatches(pdfBytes, [
    "[[ASS_ALUNO]]",
    "[[ASS_RF]]",
    "[[RUB_ALUNO]]",
    "[[TAG_INEXISTENTE]]",
  ]);

  // 1. Validate [[ASS_ALUNO]] on Page 1 (x ≈ 100, yPt from top ≈ 842 - 200 = 642)
  const assAluno = selectAnchorMatches(matches, "[[ASS_ALUNO]]", "last");
  assert.equal(assAluno.length, 1, "Deve encontrar [[ASS_ALUNO]]");
  assert.equal(assAluno[0]!.pageNumber, 1, "[[ASS_ALUNO]] deve estar na página 1");
  assert.ok(
    Math.abs(assAluno[0]!.xPt - 100) < 3,
    `xPt esperado ~100, obtido ${assAluno[0]!.xPt}`,
  );
  assert.ok(
    Math.abs(assAluno[0]!.yPt - 642) < 3,
    `yPt esperado ~642, obtido ${assAluno[0]!.yPt}`,
  );

  // 2. Validate [[ASS_RF]] on Page 2 (x ≈ 320, yPt from top ≈ 842 - 150 = 692)
  const assRf = selectAnchorMatches(matches, "[[ASS_RF]]", "last");
  assert.equal(assRf.length, 1, "Deve encontrar [[ASS_RF]]");
  assert.equal(assRf[0]!.pageNumber, 2, "[[ASS_RF]] deve estar na página 2");
  assert.ok(
    Math.abs(assRf[0]!.xPt - 320) < 3,
    `xPt esperado ~320, obtido ${assRf[0]!.xPt}`,
  );
  assert.ok(
    Math.abs(assRf[0]!.yPt - 692) < 3,
    `yPt esperado ~692, obtido ${assRf[0]!.yPt}`,
  );

  // 3. Validate fragmented + case-insensitive [[RUB_ALUNO]] across both pages
  const rubAll = selectAnchorMatches(matches, "[[RUB_ALUNO]]", "all");
  assert.equal(rubAll.length, 2, "Deve encontrar 2 ocorrências de [[RUB_ALUNO]]");
  assert.equal(
    selectAnchorMatches(matches, "[[RUB_ALUNO]]", "first")[0]!.pageNumber,
    1,
  );
  assert.equal(
    selectAnchorMatches(matches, "[[RUB_ALUNO]]", "last")[0]!.pageNumber,
    2,
  );

  // 4. Validate missing tag returns empty cleanly
  const missing = selectAnchorMatches(matches, "[[TAG_INEXISTENTE]]", "last");
  assert.equal(missing.length, 0, "Tag inexistente deve retornar vazio");

  // 5. Validate computeAnchorFieldRect clamps cleanly to [0, 1]
  const rect = computeAnchorFieldRect(assAluno[0]!, {
    height: 48,
    width: 180,
    xOffset: 0,
    yOffset: 0,
  });
  assert.ok(rect.x >= 0 && rect.x + rect.width <= 1.0001);
  assert.ok(rect.y >= 0 && rect.y + rect.height <= 1.0001);

  console.log("OK! Todos os testes de tags âncora passaram:", {
    assAluno: {
      page: assAluno[0]!.pageNumber,
      x: Number(assAluno[0]!.x.toFixed(4)),
      xPt: Number(assAluno[0]!.xPt.toFixed(2)),
      y: Number(assAluno[0]!.y.toFixed(4)),
      yPt: Number(assAluno[0]!.yPt.toFixed(2)),
    },
    assRf: {
      page: assRf[0]!.pageNumber,
      x: Number(assRf[0]!.x.toFixed(4)),
      xPt: Number(assRf[0]!.xPt.toFixed(2)),
      y: Number(assRf[0]!.y.toFixed(4)),
      yPt: Number(assRf[0]!.yPt.toFixed(2)),
    },
    computedRect: rect,
    rubAllPages: rubAll.map((r) => r.pageNumber),
  });
}

main().catch((error) => {
  console.error("Falha no teste de tags âncora:", error);
  process.exit(1);
});
