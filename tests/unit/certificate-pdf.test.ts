import assert from "node:assert/strict";
import test from "node:test";

import { PDFDocument } from "pdf-lib";

import type {
  AuditEventRecord,
  EnvelopeRecord,
} from "../../src/lib/schemas/envelope.ts";
import type { SignerRecord } from "../../src/lib/schemas/signer.ts";
import { renderEnvelopeCertificatePdf } from "../../src/lib/services/pdf-finalize.ts";
import { sha256Hex } from "../../src/lib/services/pdf-seal.ts";

async function extractPdfText(pdfBytes: Uint8Array): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const document = await pdfjs.getDocument({
    data: new Uint8Array(pdfBytes),
    useSystemFonts: false,
    verbosity: 0,
  }).promise;
  const parts: string[] = [];

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    parts.push(
      content.items
        .map((item: { str?: string }) => item.str ?? "")
        .join(" "),
    );
  }

  await document.destroy();
  return parts.join("\n");
}

test("renderEnvelopeCertificatePdf includes signer IPv4/IPv6 (with audit fallback) and all geolocation states", async () => {
  const sourceDoc = await PDFDocument.create();
  sourceDoc.addPage([612, 792]);
  const sourceBytes = await sourceDoc.save();

  const now = 1_800_000_000;
  const envelope: EnvelopeRecord = {
    completedAt: now,
    createdAt: now - 600,
    declinedAt: null,
    evidenceKey: null,
    id: "env-cert-unit-1",
    pageCount: 1,
    sentAt: now - 500,
    signedPdfKey: null,
    sourcePdfFilename: "contrato-educacional.pdf",
    sourcePdfHash: sha256Hex(sourceBytes),
    sourcePdfKey: "source.pdf",
    sourcePdfSizeBytes: sourceBytes.byteLength,
    status: "completed",
    title: "Contrato Educacional — Teste de Evidências",
    updatedAt: now,
    userId: "user-1",
    voidedAt: null,
  };

  const ipv4Direct = "177.84.122.45";
  const ipv6Direct = "2001:db8:85a3::8a2e:370:7334";
  const ipv4AuditFallback = "203.0.113.77";

  const signers: SignerRecord[] = [
    {
      createdAt: now - 600,
      email: "maria@example.com",
      id: "signer-geo-captured",
      name: "Maria de Fátima dos Santos",
      signedAt: now - 300,
      signedIp: ipv4Direct,
      signOrder: 1,
      status: "signed",
      updatedAt: now - 300,
    },
    {
      createdAt: now - 600,
      email: "joao@example.com",
      id: "signer-geo-opted-out",
      name: "João da Silva e Souza",
      signedAt: now - 200,
      signedIp: ipv6Direct,
      signOrder: 2,
      status: "signed",
      updatedAt: now - 200,
    },
    {
      createdAt: now - 600,
      email: "pedro@example.com",
      id: "signer-geo-denied",
      name: "Pedro d'Ávila",
      signedAt: now - 100,
      // No signedIp on signer row: must fall back to the signed audit event IP
      signedIp: null,
      signOrder: 3,
      status: "signed",
      updatedAt: now - 100,
    },
  ];

  const auditEvents: AuditEventRecord[] = [
    {
      actorEmail: "remetente@example.com",
      actorType: "sender",
      createdAt: now - 500,
      envelopeId: envelope.id,
      event: "sent",
      id: "evt-1",
      ipAddress: "198.51.100.10",
      metadata: null,
      userAgent: "SignuDoc-Test/1.0",
    },
    {
      actorEmail: "maria@example.com",
      actorType: "signer",
      createdAt: now - 300,
      envelopeId: envelope.id,
      event: "signed",
      id: "evt-2",
      ipAddress: ipv4Direct,
      metadata: {
        geolocation: {
          accuracyMeters: 18,
          latitude: -9.4061,
          longitude: -38.2215,
          status: "captured",
        },
        signerId: "signer-geo-captured",
      },
      userAgent: "Mozilla/5.0",
    },
    {
      actorEmail: "joao@example.com",
      actorType: "signer",
      createdAt: now - 200,
      envelopeId: envelope.id,
      event: "signed",
      id: "evt-3",
      ipAddress: ipv6Direct,
      metadata: {
        geolocation: { status: "opted_out" },
        signerId: "signer-geo-opted-out",
      },
      userAgent: "Mozilla/5.0",
    },
    {
      actorEmail: "pedro@example.com",
      actorType: "signer",
      createdAt: now - 100,
      envelopeId: envelope.id,
      event: "signed",
      id: "evt-4",
      ipAddress: ipv4AuditFallback,
      metadata: {
        geolocation: { status: "denied" },
        signerId: "signer-geo-denied",
      },
      userAgent: "Mozilla/5.0",
    },
    {
      actorEmail: null,
      actorType: "system",
      createdAt: now,
      envelopeId: envelope.id,
      event: "completed",
      id: "evt-5",
      ipAddress: null,
      metadata: null,
      userAgent: null,
    },
  ];

  const pdfBytes = await renderEnvelopeCertificatePdf(
    {
      auditEvents,
      envelope,
      signedPdfSha256: sha256Hex(sourceBytes),
      signers,
    },
    {
      seal: (doc) => doc.save({ useObjectStreams: false }),
    },
  );

  assert.ok(pdfBytes.byteLength > 1000, "Generated certificate PDF must be non-empty");
  assert.equal(Buffer.from(pdfBytes.subarray(0, 5)).toString("ascii"), "%PDF-");

  const text = await extractPdfText(pdfBytes);

  // Explicit IP label + IPv4 + IPv6 + fallback IP from audit trail
  assert.ok(text.includes("IP:"), "Certificate must render explicit 'IP:' label");
  assert.ok(text.includes(ipv4Direct), "Certificate must contain signer IPv4");
  assert.ok(text.includes(ipv6Direct), "Certificate must contain signer IPv6");
  assert.ok(
    text.includes(ipv4AuditFallback),
    "Certificate must resolve fallback IP from signed audit event",
  );

  // Geolocation states: captured coordinates, opted_out, and denied
  assert.ok(text.includes("-9.4061"), "Certificate must show captured latitude");
  assert.ok(text.includes("-38.2215"), "Certificate must show captured longitude");
  assert.match(text, /Não compartilhada pelo signatário/i);
  assert.match(text, /Não disponível/i);
});
