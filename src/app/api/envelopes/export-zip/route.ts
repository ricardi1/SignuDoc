import { NextResponse } from "next/server";

import { recordAdminAuditLog } from "@/lib/admin-audit";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { formatCnpjDisplay, getCompanyForWorkspace } from "@/lib/companies";
import { getDb, queryMany } from "@/lib/db/connection";
import { formatDateTimePtBr, formatEnvelopeStatusPtBr } from "@/lib/dashboard-envelopes";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import {
  buildContentDisposition,
  createStorageService,
} from "@/lib/services/storage";
import { resolveActiveWorkspaceFromRequest } from "@/lib/workspace-context";
import { buildZipBuffer, type ZipEntryInput } from "@/lib/zip-builder";

const NO_STORE = { "cache-control": "private, no-store" };
const MAX_EXPORT_ENVELOPES = 100;

function sanitizeFileSegment(value: string): string {
  return (
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "documento"
  );
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return /[",\r\n;]/.test(safe) ? `"${safe}"` : safe;
}

export async function GET(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const session = sessionResult;
  const database = getDb();
  const url = new URL(request.url);
  const batchKey = url.searchParams.get("batchKey")?.trim() || null;
  const tipoDocumento = url.searchParams.get("tipoDocumento")?.trim() || null;
  const competencia = url.searchParams.get("competencia")?.trim() || null;
  const statusFilter = url.searchParams.get("status")?.trim() || null;
  const search = url.searchParams.get("q")?.trim() || null;

  try {
    const { activeWorkspace } = await resolveActiveWorkspaceFromRequest(
      session.user.id,
      request,
      database,
    );
    const owningCompany = await getCompanyForWorkspace(
      activeWorkspace.id,
      database,
    );
    const companyName = owningCompany?.name ?? "";
    const companyCnpj = formatCnpjDisplay(owningCompany?.cnpj) ?? "";
    const departmentName = activeWorkspace.name;

    const conditions: string[] = ["e.workspace_id = $1"];
    const params: unknown[] = [activeWorkspace.id];

    if (batchKey) {
      params.push(batchKey);
      conditions.push(`e.batch_key = $${params.length}`);
    }
    if (tipoDocumento) {
      params.push(tipoDocumento);
      conditions.push(`e.metadata->>'tipo_documento' = $${params.length}`);
    }
    if (competencia) {
      params.push(competencia);
      conditions.push(`e.metadata->>'competencia' = $${params.length}`);
    }
    if (statusFilter && statusFilter !== "all") {
      if (statusFilter === "signed" || statusFilter === "completed") {
        conditions.push(`e.status = 'completed'`);
      } else if (statusFilter === "pending" || statusFilter === "sent") {
        conditions.push(`e.status = 'sent'`);
      } else if (statusFilter === "queued") {
        conditions.push(`e.status = 'queued'`);
      } else if (statusFilter === "expired_or_voided") {
        conditions.push(`e.status IN ('declined', 'voided')`);
      }
    }
    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      conditions.push(`(
        e.title ILIKE $${idx}
        OR COALESCE(e.batch_key, '') ILIKE $${idx}
        OR COALESCE(e.external_ref, '') ILIKE $${idx}
        OR COALESCE(e.metadata->>'chapa', '') ILIKE $${idx}
        OR COALESCE(e.metadata->>'cpf', '') ILIKE $${idx}
        OR COALESCE(e.metadata->>'tipo_documento', '') ILIKE $${idx}
        OR COALESCE(e.metadata->>'competencia', '') ILIKE $${idx}
        OR EXISTS (
          SELECT 1 FROM public.signers s2
          WHERE s2.envelope_id = e.id
            AND (s2.name ILIKE $${idx} OR COALESCE(s2.tax_id, '') ILIKE $${idx})
        )
      )`);
    }

    const envelopes = await queryMany<{
      batchKey: string | null;
      completedAt: number | null;
      createdAt: number;
      evidenceKey: string | null;
      expiresAt: number | null;
      id: string;
      metadata: Record<string, unknown> | null;
      signedPdfKey: string | null;
      signedPdfSha256: string | null;
      sourcePdfHash: string;
      status: string;
      title: string;
    }>(
      database,
      `
        SELECT
          e.id,
          e.title,
          e.status,
          e.batch_key AS "batchKey",
          e.metadata,
          e.signed_pdf_key AS "signedPdfKey",
          e.evidence_key AS "evidenceKey",
          e.source_pdf_hash AS "sourcePdfHash",
          e.signed_pdf_sha256 AS "signedPdfSha256",
          e.created_at AS "createdAt",
          e.completed_at AS "completedAt",
          e.expires_at AS "expiresAt"
        FROM public.envelopes e
        WHERE ${conditions.join(" AND ")}
        ORDER BY e.created_at DESC
        LIMIT ${MAX_EXPORT_ENVELOPES}
      `,
      params,
    );

    const envelopeIds = envelopes.map((e) => e.id);
    const signersByEnvelope = new Map<
      string,
      Array<{
        name: string;
        signedAt: number | null;
        signedIp: string | null;
        taxId: string | null;
      }>
    >();

    if (envelopeIds.length > 0) {
      const signerRows = await queryMany<{
        envelopeId: string;
        name: string;
        signedAt: number | null;
        signedIp: string | null;
        taxId: string | null;
      }>(
        database,
        `
          SELECT
            envelope_id AS "envelopeId",
            name,
            tax_id AS "taxId",
            signed_at AS "signedAt",
            signed_ip AS "signedIp"
          FROM public.signers
          WHERE envelope_id = ANY($1::text[])
          ORDER BY sign_order ASC
        `,
        [envelopeIds],
      );

      for (const row of signerRows) {
        const list = signersByEnvelope.get(row.envelopeId) ?? [];
        list.push({
          name: row.name,
          signedAt: row.signedAt !== null ? Number(row.signedAt) : null,
          signedIp: row.signedIp,
          taxId: row.taxId,
        });
        signersByEnvelope.set(row.envelopeId, list);
      }
    }

    const storageService = createStorageService();
    const zipEntries: ZipEntryInput[] = [];
    const csvHeader = [
      "empresa",
      "cnpj",
      "departamento",
      "chapa",
      "cpf",
      "nome",
      "tipo",
      "competencia",
      "status",
      "data_hora",
      "ip",
      "sha256",
    ];
    const csvRows: string[] = [];
    const usedNames = new Set<string>();

    const uniqueName = (folder: string, base: string, ext: string): string => {
      let candidate = `${folder}/${base}${ext}`;
      let counter = 2;
      while (usedNames.has(candidate)) {
        candidate = `${folder}/${base}-${counter}${ext}`;
        counter += 1;
      }
      usedNames.add(candidate);
      return candidate;
    };

    const nowUnix = Math.floor(Date.now() / 1000);

    for (const env of envelopes) {
      const meta = (env.metadata ?? {}) as Record<string, unknown>;
      const signers = signersByEnvelope.get(env.id) ?? [];
      const primarySigner = signers[0];
      const chapa = String(meta.chapa ?? "");
      const cpf = String(meta.cpf ?? primarySigner?.taxId ?? "");
      const nome = signers.map((s) => s.name).join(" | ") || env.title;
      const tipo = String(meta.tipo_documento ?? "");
      const comp = String(meta.competencia ?? "");
      const isExpired =
        env.status === "sent" &&
        env.expiresAt !== null &&
        Number(env.expiresAt) <= nowUnix;
      const statusLabel = formatEnvelopeStatusPtBr({
        expired: isExpired,
        status: env.status,
      });
      const timestamp = env.completedAt ?? primarySigner?.signedAt ?? env.createdAt;
      const ips = Array.from(
        new Set(signers.map((s) => s.signedIp).filter((ip): ip is string => Boolean(ip))),
      ).join(" | ");
      const sha256 = env.signedPdfSha256 ?? env.sourcePdfHash;

      csvRows.push(
        [
          companyName,
          companyCnpj,
          departmentName,
          chapa,
          cpf,
          nome,
          tipo,
          comp,
          statusLabel,
          formatDateTimePtBr(timestamp),
          ips || "—",
          sha256,
        ]
          .map((cell) => escapeCsvCell(String(cell)))
          .join(","),
      );

      const fileBase = sanitizeFileSegment(
        [chapa || null, env.title, env.id.slice(0, 8)].filter(Boolean).join("_"),
      );

      // 1) Signed PDF
      if (env.signedPdfKey) {
        try {
          const signedObj = await storageService.getObject(env.signedPdfKey);
          zipEntries.push({
            data: signedObj.body,
            name: uniqueName("documentos", fileBase, ".pdf"),
          });
        } catch (storageError) {
          logRouteError(storageError, {
            category: "zip_export",
            message: "Failed to read signed PDF for ZIP export.",
            metadata: { envelopeId: env.id, workspaceId: activeWorkspace.id },
            path: getRequestPathname(request),
            userId: session.user.id,
          });
        }
      }

      // 2) Full owner Completion Certificate (evidence_key — NEVER the reduced email certificate)
      if (env.evidenceKey) {
        try {
          const certObj = await storageService.getObject(env.evidenceKey);
          zipEntries.push({
            data: certObj.body,
            name: uniqueName("certificados", `${fileBase}-certificado-completo`, ".pdf"),
          });
        } catch (storageError) {
          logRouteError(storageError, {
            category: "zip_export",
            message: "Failed to read full completion certificate for ZIP export.",
            metadata: { envelopeId: env.id, workspaceId: activeWorkspace.id },
            path: getRequestPathname(request),
            userId: session.user.id,
          });
        }
      }

      // 3) Uploaded signer attachments in organized `anexos/` subfolder
      try {
        const envAttachments = await queryMany<{
          blobUrl: string | null;
          label: string;
          mimeType: string | null;
        }>(
          database,
          `
            SELECT
              blob_url AS "blobUrl",
              label,
              mime_type AS "mimeType"
            FROM public.signer_attachments
            WHERE envelope_id = $1
              AND blob_url IS NOT NULL
            ORDER BY created_at ASC
          `,
          [env.id],
        );

        for (const att of envAttachments) {
          if (!att.blobUrl) continue;
          const attObj = await storageService.getObject(att.blobUrl);
          const ext =
            att.mimeType === "application/pdf"
              ? ".pdf"
              : att.mimeType === "image/png"
                ? ".png"
                : ".jpg";
          const attBase = sanitizeFileSegment(`${fileBase}-${att.label}`);
          zipEntries.push({
            data: attObj.body,
            name: uniqueName("anexos", attBase, ext),
          });
        }
      } catch (attError) {
        logRouteError(attError, {
          category: "zip_export",
          message: "Failed to include signer attachments in ZIP export.",
          metadata: { envelopeId: env.id, workspaceId: activeWorkspace.id },
          path: getRequestPathname(request),
          userId: session.user.id,
        });
      }
    }

    const csvContent = `\uFEFF${csvHeader.map(escapeCsvCell).join(",")}\r\n${csvRows.join("\r\n")}`;
    zipEntries.unshift({
      data: new TextEncoder().encode(csvContent),
      name: "relatorio-auditoria.csv",
    });

    const zipBytes = buildZipBuffer(zipEntries);
    const zipFilename = `${sanitizeFileSegment(
      batchKey
        ? `lote-${batchKey}`
        : `exportacao-${activeWorkspace.slug}`,
    )}.zip`;

    await recordAdminAuditLog(
      {
        action: "batch.zip_exported",
        actorUserId: session.user.id,
        category: "documents",
        companyId: owningCompany?.id ?? null,
        ipAddress: getClientIpAddress(request.headers),
        metadata: { envelopeCount: envelopes.length, zipFilename },
        resourceId: batchKey || activeWorkspace.id,
        resourceLabel: batchKey || activeWorkspace.name,
        resourceType: "batch_export",
        workspaceId: activeWorkspace.id,
      },
      database,
    );

    return new NextResponse(Buffer.from(zipBytes), {
      headers: {
        ...NO_STORE,
        "content-disposition": buildContentDisposition(zipFilename, "attachment"),
        "content-length": String(zipBytes.length),
        "content-type": "application/zip",
        "x-content-type-options": "nosniff",
      },
      status: 200,
    });
  } catch (error) {
    logRouteError(error, {
      category: "zip_export",
      ipAddress: getClientIpAddress(request.headers),
      message: "Failed to build consolidated ZIP export.",
      metadata: { batchKey },
      path: getRequestPathname(request),
      userId: session.user.id,
    });
    return NextResponse.json(
      { error: "Não foi possível gerar o arquivo ZIP consolidado." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
