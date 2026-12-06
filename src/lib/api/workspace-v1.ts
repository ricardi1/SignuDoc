import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

import {
  listEffectiveAnchorRulesForWorkspace,
  type AnchorRuleRecord,
} from "@/lib/anchor-rules";
import { getDb, queryMany, queryOne } from "@/lib/db/connection";
import {
  createDraftEnvelope,
  deleteDraftEnvelope,
  EnvelopeMutationError,
  replaceDraftEnvelopeFields,
  replaceDraftEnvelopeSigners,
  sendDraftEnvelope,
} from "@/lib/envelopes";
import { setEnvelopeOrganization } from "@/lib/folders-tags";
import {
  computeAnchorFieldRect,
  extractPdfAnchorMatches,
  scanPdfDynamicAnchors,
  selectAnchorMatches,
  type DynamicPdfAnchorMatch,
  type PdfAnchorMatch,
} from "@/lib/pdf-anchors";
import { normalizeBrazilPhone } from "@/lib/phone";
import { logRouteError } from "@/lib/security/logging";
import { recordAuditEvent } from "@/lib/services/audit";
import { normalizeTaxId } from "@/lib/tax-id";
import { MAX_UPLOAD_SIZE_BYTES } from "@/lib/types/domain";
import { resolveAppUrl } from "@/lib/utils/env";
import type { AuthenticatedWorkspaceApiKey } from "@/lib/workspace-api-keys";
import {
  getCompanyBySlug,
  getCompanyForWorkspace,
  getWorkspaceDeliveryDefaults,
} from "@/lib/companies";
import {
  insertEnvelopeDocuments,
  mergeKitPdfDocuments,
} from "@/lib/envelope-documents";
import { resolveWorkspaceBySlug } from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

const fieldInputSchema = z.object({
  height: z.number().positive().max(1).optional(),
  label: z.string().trim().max(120).optional(),
  page: z.number().int().positive().optional(),
  pageNumber: z.number().int().positive().optional(),
  required: z.boolean().optional().default(true),
  type: z
    .enum(["signature", "initials", "date", "text", "name", "checkbox"])
    .default("signature"),
  width: z.number().positive().max(1).optional(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});

const anchorFieldInputSchema = z.object({
  anchor_tag: z.string().trim().min(1, "anchor_tag é obrigatório.").max(120),
  fallback_height: z.number().positive().max(1).optional(),
  fallback_page: z.number().int().positive().optional(),
  fallback_width: z.number().positive().max(1).optional(),
  fallback_x: z.number().min(0).max(1).optional(),
  fallback_y: z.number().min(0).max(1).optional(),
  height: z.number().positive().optional().default(48),
  label: z.string().trim().max(120).optional(),
  match_mode: z.enum(["first", "last", "all"]).optional().default("last"),
  required: z.boolean().optional().default(true),
  type: z
    .enum(["signature", "initials", "date", "text", "name", "checkbox"])
    .optional()
    .default("signature"),
  width: z.number().positive().optional().default(180),
  x_offset: z.number().optional().default(0),
  y_offset: z.number().optional().default(0),
});

const rootAnchorFieldInputSchema = anchorFieldInputSchema.extend({
  signer_email: z.string().trim().email().optional(),
  signer_index: z.number().int().min(0).optional(),
});

const anchorRoleSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9_]{1,40}$/, "anchorRole deve conter apenas letras, números e underline.")
  .nullable()
  .optional();

const kitDocumentInputSchema = z.object({
  file_name: z.string().trim().min(1).max(255).optional(),
  filename: z.string().trim().min(1).max(255).optional(),
  pdf_base64: z.string().trim().min(1, "Cada documento do kit exige pdf_base64."),
  title: z.string().trim().min(1).max(160).optional(),
});

const signerInputSchema = z.object({
  anchorRole: anchorRoleSchema,
  anchor_fields: z.array(anchorFieldInputSchema).optional(),
  anchor_role: anchorRoleSchema,
  email: z.string().trim().email("E-mail do signatário inválido."),
  fields: z.array(fieldInputSchema).optional(),
  name: z.string().trim().min(1, "Nome do signatário é obrigatório.").max(160),
  order: z.number().int().positive().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  role: z.enum(["signer", "approver", "witness", "cc"]).optional().default("signer"),
  routingOrder: z.number().int().positive().optional(),
  tax_id: z.string().trim().max(32).nullable().optional(),
});

const envelopeMetadataSchema = z
  .record(z.string().trim().min(1).max(64), z.union([z.string().max(240), z.number(), z.boolean(), z.null()]))
  .optional();

export const workspaceV1CreateEnvelopeSchema = z
  .object({
    batchKey: z.string().trim().min(1).max(120).nullable().optional(),
    batchLabel: z.string().trim().min(1).max(160).nullable().optional(),
    batch_key: z.string().trim().min(1).max(120).nullable().optional(),
    batch_label: z.string().trim().min(1).max(160).nullable().optional(),
    company: z.string().trim().toLowerCase().min(1).max(64).optional(),
    dispatchMode: z.enum(["immediate", "queued"]).optional(),
    dispatch_mode: z.enum(["immediate", "queued"]).optional(),
    documents: z.array(kitDocumentInputSchema).min(1).max(25).optional(),
    expirationDays: z.number().int().min(1).max(365).nullable().optional(),
    expiresAt: z.number().int().positive().nullable().optional(),
    externalRef: z.string().trim().min(1).max(160).nullable().optional(),
    external_id: z.string().trim().min(1).max(160).nullable().optional(),
    external_ref: z.string().trim().min(1).max(160).nullable().optional(),
    fields: z.array(rootAnchorFieldInputSchema).optional(),
    file_name: z.string().trim().min(1).max(255).optional().default("documento.pdf"),
    folder_id: z.string().trim().min(1).nullable().optional(),
    maxReminders: z.number().int().min(1).max(20).optional(),
    metadata: envelopeMetadataSchema,
    pdf_base64: z.string().trim().min(1).optional(),
    reminderIntervalDays: z.number().int().min(0).max(30).nullable().optional(),
    request_geolocation: z.boolean().optional().default(false),
    require_whatsapp_otp: z.boolean().optional().default(false),
    send_immediately: z.boolean().optional().default(true),
    signers: z
      .array(signerInputSchema)
      .min(1, "Informe pelo menos um signatário."),
    signingOrderMode: z.enum(["parallel", "sequential"]).optional(),
    tag_ids: z.array(z.string().trim().min(1)).max(30).optional(),
    title: z
      .string()
      .trim()
      .min(1, "O campo title é obrigatório.")
      .max(160, "O título pode ter no máximo 160 caracteres."),
    workspace: z.string().trim().toLowerCase().min(1).max(64).optional(),
  })
  .refine((v) => Boolean(v.pdf_base64) || Boolean(v.documents && v.documents.length > 0), {
    message: "Informe pdf_base64 ou um array documents[] com pelo menos um PDF.",
  });

function normalizeBaseUrl(): string {
  return (resolveAppUrl()?.trim() ?? "").replace(/\/+$/, "");
}

function decodePdfBase64(raw: string): Uint8Array | null {
  const cleaned = raw
    .replace(/^data:application\/pdf;base64,/i, "")
    .replace(/\s+/g, "");

  if (!cleaned) {
    return null;
  }

  const buffer = Buffer.from(cleaned, "base64");
  if (buffer.length < 5 || buffer.length > MAX_UPLOAD_SIZE_BYTES) {
    return null;
  }

  // Validate PDF magic header `%PDF-`
  if (
    buffer[0] !== 0x25 ||
    buffer[1] !== 0x50 ||
    buffer[2] !== 0x44 ||
    buffer[3] !== 0x46 ||
    buffer[4] !== 0x2d
  ) {
    return null;
  }

  return new Uint8Array(buffer);
}

export async function handleWorkspaceV1ListEnvelopes(
  request: Request,
  auth: AuthenticatedWorkspaceApiKey,
): Promise<NextResponse> {
  const url = new URL(request.url);
  const externalId = url.searchParams.get("external_id")?.trim() || null;
  const database = getDb();

  const envelopes = await queryMany<{
    completedAt: number | null;
    createdAt: number;
    declinedAt: number | null;
    expiresAt: number | null;
    externalId: string | null;
    id: string;
    sentAt: number | null;
    status: string;
    title: string;
    voidedAt: number | null;
  }>(
    database,
    externalId
      ? `
          SELECT
            id,
            external_id AS "externalId",
            title,
            status,
            created_at AS "createdAt",
            sent_at AS "sentAt",
            completed_at AS "completedAt",
            declined_at AS "declinedAt",
            voided_at AS "voidedAt",
            expires_at AS "expiresAt"
          FROM envelopes
          WHERE workspace_id = $1 AND external_id = $2
          ORDER BY created_at DESC
          LIMIT 50
        `
      : `
          SELECT
            id,
            external_id AS "externalId",
            title,
            status,
            created_at AS "createdAt",
            sent_at AS "sentAt",
            completed_at AS "completedAt",
            declined_at AS "declinedAt",
            voided_at AS "voidedAt",
            expires_at AS "expiresAt"
          FROM envelopes
          WHERE workspace_id = $1
          ORDER BY created_at DESC
          LIMIT 50
        `,
    externalId ? [auth.workspaceId, externalId] : [auth.workspaceId],
  );

  const envelopeIds = envelopes.map((item) => item.id);
  const signersByEnvelope = new Map<
    string,
    Array<{
      email: string;
      id: string;
      name: string;
      phone: string | null;
      role: string;
      signed_at: string | null;
      status: string;
      tax_id: string | null;
    }>
  >();

  if (envelopeIds.length > 0) {
    const signerRows = await queryMany<{
      email: string;
      envelopeId: string;
      id: string;
      name: string;
      phone: string | null;
      role: string;
      signedAt: number | null;
      status: string;
      taxId: string | null;
    }>(
      database,
      `
        SELECT
          id,
          envelope_id AS "envelopeId",
          name,
          email,
          role,
          status,
          signed_at AS "signedAt",
          tax_id AS "taxId",
          phone
        FROM signers
        WHERE envelope_id = ANY($1::text[])
        ORDER BY sign_order ASC
      `,
      [envelopeIds],
    );

    for (const row of signerRows) {
      const list = signersByEnvelope.get(row.envelopeId) ?? [];
      list.push({
        email: row.email,
        id: row.id,
        name: row.name,
        phone: row.phone,
        role: row.role,
        signed_at: row.signedAt
          ? new Date(Number(row.signedAt) * 1000).toISOString()
          : null,
        status: row.status,
        tax_id: row.taxId,
      });
      signersByEnvelope.set(row.envelopeId, list);
    }
  }

  const baseUrl = normalizeBaseUrl();
  const toIso = (unix: number | null) =>
    unix !== null ? new Date(Number(unix) * 1000).toISOString() : null;

  return NextResponse.json(
    {
      data: envelopes.map((env) => ({
        completed_at: toIso(env.completedAt),
        created_at: toIso(env.createdAt),
        declined_at: toIso(env.declinedAt),
        download_api_url: baseUrl
          ? `${baseUrl}/api/v1/envelopes/${env.id}/download`
          : `/api/v1/envelopes/${env.id}/download`,
        expires_at: toIso(env.expiresAt),
        external_id: env.externalId,
        id: env.id,
        sent_at: toIso(env.sentAt),
        signers: signersByEnvelope.get(env.id) ?? [],
        status: env.status,
        title: env.title,
        verify_url: baseUrl ? `${baseUrl}/verify` : "/verify",
        voided_at: toIso(env.voidedAt),
      })),
      workspace_id: auth.workspaceId,
    },
    { headers: NO_STORE, status: 200 },
  );
}

export async function handleWorkspaceV1CreateEnvelope(
  auth: AuthenticatedWorkspaceApiKey,
  rawBody: unknown,
): Promise<NextResponse> {
  const parsed = workspaceV1CreateEnvelopeSchema.safeParse(rawBody);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Payload da requisição inválido.",
      },
      { headers: NO_STORE, status: 400 },
    );
  }

  const input = parsed.data;
  let pdfBytes: Uint8Array;
  let mergedKit: Awaited<ReturnType<typeof mergeKitPdfDocuments>> | null = null;

  if (input.documents && input.documents.length > 0) {
    const kitInputs = [];
    for (let i = 0; i < input.documents.length; i += 1) {
      const doc = input.documents[i]!;
      const decoded = decodePdfBase64(doc.pdf_base64);
      if (!decoded) {
        return NextResponse.json(
          {
            error: `O documento #${i + 1} em documents[] não contém um PDF válido (%PDF-).`,
          },
          { headers: NO_STORE, status: 400 },
        );
      }
      const rawName = doc.file_name ?? doc.filename ?? `documento-${i + 1}.pdf`;
      const safeName = rawName.toLowerCase().endsWith(".pdf")
        ? rawName
        : `${rawName}.pdf`;
      kitInputs.push({
        bytes: decoded,
        originalFilename: safeName,
        title: doc.title?.trim() || safeName.replace(/\.pdf$/i, ""),
      });
    }
    mergedKit = await mergeKitPdfDocuments(kitInputs);
    pdfBytes = mergedKit.mergedBytes;
  } else {
    const decodedSingle = decodePdfBase64(input.pdf_base64 ?? "");
    if (!decodedSingle) {
      return NextResponse.json(
        {
          error:
            "O campo pdf_base64 deve conter um arquivo PDF válido (%PDF-) dentro do limite de tamanho.",
        },
        { headers: NO_STORE, status: 400 },
      );
    }
    pdfBytes = decodedSingle;
  }

  const database = getDb();

  // Enforce strict Company -> Workspace isolation when caller explicitly passes company/workspace slugs.
  const owningCompany = await getCompanyForWorkspace(auth.workspaceId, database);

  if (input.company) {
    const requestedCompany = await getCompanyBySlug(input.company, database);
    if (!requestedCompany) {
      return NextResponse.json(
        { error: `Empresa '${input.company}' não encontrada.` },
        { headers: NO_STORE, status: 404 },
      );
    }
    if (!owningCompany || requestedCompany.id !== owningCompany.id) {
      return NextResponse.json(
        {
          error:
            "Esta chave de API não tem permissão para criar envelopes nesta empresa.",
        },
        { headers: NO_STORE, status: 403 },
      );
    }
  }

  if (input.workspace) {
    const requestedWs = await queryOne<{ id: string }>(
      database,
      owningCompany
        ? `SELECT id FROM public.workspaces WHERE company_id = $1 AND slug = $2 LIMIT 1`
        : `SELECT id FROM public.workspaces WHERE slug = $1 LIMIT 1`,
      owningCompany ? [owningCompany.id, input.workspace] : [input.workspace],
    );
    if (!requestedWs) {
      const anyWs = await resolveWorkspaceBySlug(input.workspace, database);
      return NextResponse.json(
        {
          error: anyWs
            ? "Esta chave de API não tem permissão para criar envelopes neste workspace."
            : `Workspace '${input.workspace}' não encontrado.`,
        },
        { headers: NO_STORE, status: anyWs ? 403 : 404 },
      );
    }
    if (requestedWs.id !== auth.workspaceId) {
      return NextResponse.json(
        {
          error:
            "Esta chave de API não tem permissão para criar envelopes neste workspace.",
        },
        { headers: NO_STORE, status: 403 },
      );
    }
  }

  const batchKey = input.batchKey ?? input.batch_key ?? null;
  const batchLabel = input.batchLabel ?? input.batch_label ?? null;
  const externalRef = input.externalRef ?? input.external_ref ?? null;
  const dispatchMode = input.dispatchMode ?? input.dispatch_mode ?? "immediate";
  const metadataJson = input.metadata ?? {};

  // Idempotency by (workspace_id, external_ref): return existing envelope without duplicating.
  if (externalRef) {
    const existingByRef = await queryOne<{
      batchKey: string | null;
      externalId: string | null;
      externalRef: string | null;
      id: string;
      status: string;
    }>(
      database,
      `
        SELECT
          id,
          status,
          external_id AS "externalId",
          external_ref AS "externalRef",
          batch_key AS "batchKey"
        FROM public.envelopes
        WHERE workspace_id = $1 AND external_ref = $2
        LIMIT 1
      `,
      [auth.workspaceId, externalRef],
    );

    if (existingByRef) {
      return NextResponse.json(
        {
          batchKey: existingByRef.batchKey,
          externalRef: existingByRef.externalRef,
          external_id: existingByRef.externalId,
          id: existingByRef.id,
          idempotent: true,
          status: existingByRef.status,
          workspace_id: auth.workspaceId,
        },
        { headers: NO_STORE, status: 200 },
      );
    }
  }

  // Validate folder_id belongs to the API key's workspace if provided.
  if (input.folder_id) {
    const folder = await queryOne<{ id: string }>(
      database,
      `SELECT id FROM folders WHERE id = $1 AND workspace_id = $2 LIMIT 1`,
      [input.folder_id, auth.workspaceId],
    );
    if (!folder) {
      return NextResponse.json(
        { error: "Pasta (folder_id) não encontrada neste departamento." },
        { headers: NO_STORE, status: 400 },
      );
    }
  }

  // Validate tag_ids belong to the API key's workspace if provided.
  if (input.tag_ids && input.tag_ids.length > 0) {
    const uniqueTags = Array.from(new Set(input.tag_ids));
    const foundTags = await queryMany<{ id: string }>(
      database,
      `SELECT id FROM tags WHERE id = ANY($1::text[]) AND workspace_id = $2`,
      [uniqueTags, auth.workspaceId],
    );
    if (foundTags.length !== uniqueTags.length) {
      return NextResponse.json(
        {
          error:
            "Uma ou mais etiquetas (tag_ids) não pertencem a este departamento.",
        },
        { headers: NO_STORE, status: 400 },
      );
    }
  }

  const fileName = input.file_name.toLowerCase().endsWith(".pdf")
    ? input.file_name
    : `${input.file_name}.pdf`;

  const draft = await createDraftEnvelope(
    auth.userId,
    {
      sourcePdf: {
        body: pdfBytes,
        contentType: "application/pdf",
        filename: fileName,
      },
      title: input.title,
      workspaceId: auth.workspaceId,
    },
    { database },
  );

  const envelopeId = draft.envelope.id;

  try {
    // Persist EnvelopeDocument records for 1-PDF and Multi-PDF kits
    if (mergedKit) {
      await insertEnvelopeDocuments(
        envelopeId,
        mergedKit.documents.map((doc) => ({
          id: doc.id,
          originalFilename: doc.originalFilename,
          originalSha256: doc.originalSha256,
          pageCount: doc.pageCount,
          pageEnd: doc.pageEnd,
          pageStart: doc.pageStart,
          position: doc.position,
          storagePath: draft.envelope.sourcePdfKey,
          title: doc.title,
        })),
        database,
      );
    } else {
      await insertEnvelopeDocuments(
        envelopeId,
        [
          {
            originalFilename: fileName,
            originalSha256: createHash("sha256").update(pdfBytes).digest("hex"),
            pageCount: Math.max(1, draft.envelope.pageCount),
            pageEnd: Math.max(1, draft.envelope.pageCount),
            pageStart: 1,
            position: 1,
            storagePath: draft.envelope.sourcePdfKey,
            title: input.title,
          },
        ],
        database,
      );
    }

    // Inherit Department defaults for expiration & automatic reminders when omitted
    const wsDefaults = await getWorkspaceDeliveryDefaults(
      auth.workspaceId,
      database,
    );
    const nowUnix = Math.floor(Date.now() / 1000);
    const resolvedExpiresAt =
      input.expiresAt !== undefined
        ? input.expiresAt
        : input.expirationDays !== undefined
          ? input.expirationDays !== null
            ? nowUnix + input.expirationDays * 86_400
            : null
          : wsDefaults.defaultExpirationDays !== null
            ? nowUnix + wsDefaults.defaultExpirationDays * 86_400
            : null;
    const resolvedReminderInterval =
      input.reminderIntervalDays !== undefined
        ? input.reminderIntervalDays && input.reminderIntervalDays > 0
          ? input.reminderIntervalDays
          : null
        : wsDefaults.defaultReminderIntervalDays > 0
          ? wsDefaults.defaultReminderIntervalDays
          : null;
    const resolvedMaxReminders =
      input.maxReminders ?? wsDefaults.defaultMaxReminders ?? 3;
    const resolvedSigningOrderMode = input.signingOrderMode ?? "parallel";

    // Persist external_id, batching, idempotency external_ref, metadata, dispatch_mode, defaults and workflow mode.
    await database.query(
      `
        UPDATE envelopes
        SET
          external_id = $1,
          require_whatsapp_otp = $2,
          request_geolocation = $3,
          batch_key = $4,
          batch_label = $5,
          external_ref = $6,
          metadata = $7::jsonb,
          dispatch_mode = $8,
          expires_at = $9,
          reminder_interval_days = $10,
          max_reminders = $11,
          signing_order_mode = $12
        WHERE id = $13
      `,
      [
        input.external_id ?? null,
        input.require_whatsapp_otp,
        input.request_geolocation,
        batchKey,
        batchLabel,
        externalRef,
        JSON.stringify(metadataJson),
        dispatchMode,
        resolvedExpiresAt,
        resolvedReminderInterval,
        resolvedMaxReminders,
        resolvedSigningOrderMode,
        envelopeId,
      ],
    );

    if (input.folder_id !== undefined || input.tag_ids !== undefined) {
      await setEnvelopeOrganization(
        auth.userId,
        envelopeId,
        {
          ...(input.folder_id !== undefined
            ? { folderId: input.folder_id }
            : {}),
          ...(input.tag_ids !== undefined ? { tagIds: input.tag_ids } : {}),
        },
        database,
      );
    }

    const activeSignersInput = input.signers.filter((s) => s.role !== "cc");
    const ccRecipientsInput = input.signers.filter((s) => s.role === "cc");

    const sortedSigners = [...activeSignersInput].sort(
      (a, b) =>
        (a.routingOrder ?? a.order ?? 999) - (b.routingOrder ?? b.order ?? 999),
    );

    const savedSigners = await replaceDraftEnvelopeSigners(
      auth.userId,
      envelopeId,
      {
        copyRecipients: ccRecipientsInput.map((cc) => ({
          email: cc.email,
          name: cc.name,
        })),
        signers: sortedSigners.map((signer, index) => ({
          email: signer.email,
          name: signer.name,
          phone: signer.phone ? normalizeBrazilPhone(signer.phone) : undefined,
          role: signer.role === "cc" ? "signer" : signer.role,
          signingStep:
            resolvedSigningOrderMode === "sequential"
              ? (signer.routingOrder ?? signer.order ?? index + 1)
              : (signer.routingOrder ?? signer.order ?? 1),
          taxId: signer.tax_id ? normalizeTaxId(signer.tax_id) : undefined,
        })),
      },
      database,
    );

    // Persist optional anchor_role on each signer
    for (let i = 0; i < savedSigners.signers.length; i += 1) {
      const savedSigner = savedSigners.signers[i]!;
      const sourceSigner = sortedSigners[i];
      const resolvedAnchorRole =
        sourceSigner?.anchorRole ?? sourceSigner?.anchor_role ?? null;
      if (resolvedAnchorRole) {
        await database.query(
          `UPDATE public.signers SET anchor_role = $1 WHERE id = $2`,
          [resolvedAnchorRole, savedSigner.id],
        );
      }
    }

    const hasRoleBasedAnchors = sortedSigners.some(
      (s) => Boolean(s.anchorRole ?? s.anchor_role),
    );
    let dynamicMatches: DynamicPdfAnchorMatch[] = [];
    let workspaceAnchorRules: AnchorRuleRecord[] = [];
    if (hasRoleBasedAnchors) {
      try {
        [workspaceAnchorRules, dynamicMatches] = await Promise.all([
          listEffectiveAnchorRulesForWorkspace(auth.workspaceId, database),
          scanPdfDynamicAnchors(pdfBytes),
        ]);
      } catch (scanError) {
        logRouteError(scanError, {
          category: "anchor_engine",
          message: "Failed to scan dynamic [[PREFIXO_PAPEL]] anchors from PDF.",
          metadata: { envelopeId, workspaceId: auth.workspaceId },
          path: "/api/v1/envelopes",
        });
      }
    }
    const activeRulesByPrefix = new Map<string, AnchorRuleRecord>();
    for (const rule of workspaceAnchorRules) {
      if (rule.active) {
        activeRulesByPrefix.set(rule.prefix.toUpperCase(), rule);
      }
    }

    // Collect all requested anchor_fields (signer-level + root-level)
    const rootAnchorFieldsBySignerIndex = new Map<
      number,
      Array<z.infer<typeof anchorFieldInputSchema>>
    >();
    const allAnchorTags = new Set<string>();

    sortedSigners.forEach((signer) => {
      for (const af of signer.anchor_fields ?? []) {
        allAnchorTags.add(af.anchor_tag);
      }
    });

    for (const rf of input.fields ?? []) {
      let targetIndex = -1;
      if (typeof rf.signer_index === "number" && rf.signer_index < sortedSigners.length) {
        targetIndex = rf.signer_index;
      } else if (rf.signer_email) {
        const needle = rf.signer_email.toLowerCase();
        targetIndex = sortedSigners.findIndex(
          (s) => s.email.toLowerCase() === needle,
        );
      }
      if (targetIndex >= 0) {
        const existing = rootAnchorFieldsBySignerIndex.get(targetIndex) ?? [];
        existing.push(rf);
        rootAnchorFieldsBySignerIndex.set(targetIndex, existing);
        allAnchorTags.add(rf.anchor_tag);
      }
    }

    const hasAnchorRequests = allAnchorTags.size > 0;
    let pdfAnchorMatches: PdfAnchorMatch[] = [];
    if (hasAnchorRequests) {
      try {
        pdfAnchorMatches = await extractPdfAnchorMatches(
          pdfBytes,
          Array.from(allAnchorTags),
        );
      } catch (anchorError) {
        console.warn("[api/v1/envelopes] Falha ao extrair tags âncora do PDF:", {
          envelopeId,
          error:
            anchorError instanceof Error
              ? anchorError.message
              : String(anchorError),
          external_id: input.external_id ?? null,
          workspace_id: auth.workspaceId,
        });
      }
    }

    const anchorResolution: {
      matched: Array<{
        anchor_tag: string;
        page: number;
        signer_email: string;
        type: string;
        x: number;
        y: number;
      }>;
      unmatched: Array<{
        anchor_tag: string;
        signer_email: string;
        type: string;
      }>;
    } = {
      matched: [],
      unmatched: [],
    };

    // Map anchor fields + explicit fields, or generate a clean default signature field
    // per signer/witness when send_immediately is true so integrations don't fail.
    const maxPage = Math.max(1, draft.envelope.pageCount || 1);
    const fieldsToSave: Array<{
      autoFillSource?: string | null;
      height: number;
      label?: string;
      maskBackground?: boolean;
      page: number;
      required: boolean;
      signerId: string;
      type: "checkbox" | "date" | "initials" | "name" | "signature" | "text";
      width: number;
      x: number;
      y: number;
    }> = [];

    let totalDynamicAnchorMatched = 0;

    savedSigners.signers.forEach((savedSigner, index) => {
      const sourceSigner = sortedSigners[index];
      const explicitFields = sourceSigner?.fields ?? [];
      const signerAnchorFields = [
        ...(sourceSigner?.anchor_fields ?? []),
        ...(rootAnchorFieldsBySignerIndex.get(index) ?? []),
      ];
      const signerAnchorRole = (
        sourceSigner?.anchorRole ??
        sourceSigner?.anchor_role ??
        ""
      )
        .trim()
        .toUpperCase();
      let placedForSigner = 0;

      // 1) Configurable Anchor Engine: match [[PREFIXO_PAPEL]] against signer's anchorRole
      if (signerAnchorRole && dynamicMatches.length > 0) {
        const matchesForRole = dynamicMatches.filter(
          (m) => m.role === signerAnchorRole,
        );
        const matchesByPrefix = new Map<string, DynamicPdfAnchorMatch[]>();
        for (const m of matchesForRole) {
          const list = matchesByPrefix.get(m.prefix) ?? [];
          list.push(m);
          matchesByPrefix.set(m.prefix, list);
        }

        for (const [prefix, prefixMatches] of matchesByPrefix.entries()) {
          const rule = activeRulesByPrefix.get(prefix);
          if (!rule) {
            continue;
          }
          const selectedMatches = rule.applyAllOccurrences
            ? prefixMatches
            : [prefixMatches[prefixMatches.length - 1]!];

          for (const match of selectedMatches) {
            const rect = computeAnchorFieldRect(match, {
              height: rule.height,
              width: rule.width,
              xOffset: rule.offsetX,
              yOffset: rule.offsetY,
            });
            const mappedType =
              rule.fieldType === "cpf" ? "text" : rule.fieldType;
            fieldsToSave.push({
              ...(rule.fieldType === "cpf" ? { autoFillSource: "cpf", label: "CPF" } : {}),
              height: rect.height,
              maskBackground: rule.maskBackground,
              page: Math.min(Math.max(1, rect.pageNumber), maxPage),
              required: rule.required,
              signerId: savedSigner.id,
              type: mappedType,
              width: rect.width,
              x: rect.x,
              y: rect.y,
            });
            placedForSigner += 1;
            totalDynamicAnchorMatched += 1;
            anchorResolution.matched.push({
              anchor_tag: match.tag,
              page: rect.pageNumber,
              signer_email: savedSigner.email,
              type: rule.fieldType,
              x: Number(rect.x.toFixed(4)),
              y: Number(rect.y.toFixed(4)),
            });
          }
        }
      }

      for (const af of signerAnchorFields) {
        const selected = selectAnchorMatches(
          pdfAnchorMatches,
          af.anchor_tag,
          af.match_mode,
        );

        if (selected.length > 0) {
          for (const match of selected) {
            const rect = computeAnchorFieldRect(match, {
              height: af.height,
              width: af.width,
              xOffset: af.x_offset,
              yOffset: af.y_offset,
            });
            fieldsToSave.push({
              height: rect.height,
              ...(af.label ? { label: af.label } : {}),
              page: Math.min(Math.max(1, rect.pageNumber), maxPage),
              required: af.required,
              signerId: savedSigner.id,
              type: af.type,
              width: rect.width,
              x: rect.x,
              y: rect.y,
            });
            placedForSigner += 1;
            anchorResolution.matched.push({
              anchor_tag: af.anchor_tag,
              page: rect.pageNumber,
              signer_email: savedSigner.email,
              type: af.type,
              x: Number(rect.x.toFixed(4)),
              y: Number(rect.y.toFixed(4)),
            });
          }
        } else {
          console.warn("[api/v1/envelopes] Anchor tag não encontrada no PDF:", {
            anchor_tag: af.anchor_tag,
            envelopeId,
            external_id: input.external_id ?? null,
            signer_email: savedSigner.email,
            workspace_id: auth.workspaceId,
          });
          anchorResolution.unmatched.push({
            anchor_tag: af.anchor_tag,
            signer_email: savedSigner.email,
            type: af.type,
          });

          if (
            af.fallback_x !== undefined &&
            af.fallback_y !== undefined
          ) {
            const fbPage = Math.min(
              Math.max(1, af.fallback_page ?? maxPage),
              maxPage,
            );
            fieldsToSave.push({
              height:
                af.fallback_height ?? (af.type === "signature" ? 0.065 : 0.04),
              ...(af.label ? { label: af.label } : {}),
              page: fbPage,
              required: af.required,
              signerId: savedSigner.id,
              type: af.type,
              width:
                af.fallback_width ?? (af.type === "signature" ? 0.28 : 0.22),
              x: Math.min(Math.max(0.02, af.fallback_x), 0.7),
              y: Math.min(Math.max(0.02, af.fallback_y), 0.9),
            });
            placedForSigner += 1;
          }
        }
      }

      if (explicitFields.length > 0) {
        for (const field of explicitFields) {
          const resolvedPage = field.page ?? field.pageNumber ?? 1;
          fieldsToSave.push({
            height: field.height ?? (field.type === "signature" ? 0.065 : 0.04),
            ...(field.label ? { label: field.label } : {}),
            page: Math.min(Math.max(1, resolvedPage), maxPage),
            required: field.required,
            signerId: savedSigner.id,
            type: field.type,
            width: field.width ?? (field.type === "signature" ? 0.28 : 0.22),
            x: Math.min(Math.max(0.02, field.x), 0.7),
            y: Math.min(Math.max(0.02, field.y), 0.9),
          });
          placedForSigner += 1;
        }
      }

      if (
        placedForSigner === 0 &&
        (input.send_immediately || dispatchMode === "queued") &&
        savedSigner.role !== "approver"
      ) {
        // Place default signature box near the bottom of the last page.
        const col = index % 2;
        const row = Math.floor(index / 2);
        fieldsToSave.push({
          height: 0.065,
          page: maxPage,
          required: true,
          signerId: savedSigner.id,
          type: "signature",
          width: 0.34,
          x: col === 0 ? 0.08 : 0.56,
          y: Math.max(0.08, 0.84 - row * 0.1),
        });
      }
    });

    if (fieldsToSave.length > 0) {
      await replaceDraftEnvelopeFields(
        auth.userId,
        envelopeId,
        { fields: fieldsToSave },
        database,
      );

      // Map each field to its exact EnvelopeDocument in multi-PDF kits
      if (mergedKit && mergedKit.documents.length > 0) {
        const kitDocs = mergedKit.documents;
        for (const doc of kitDocs) {
          await database
            .query(
              `
                UPDATE public.fields
                SET document_id = $1
                WHERE envelope_id = $2
                  AND page >= $3
                  AND page <= $4
              `,
              [doc.id, envelopeId, doc.pageStart, doc.pageEnd],
            )
            .catch(() => undefined);
        }
      }
    }

    // Safe fallback warning recorded in audit history when anchorRole was requested but no anchor matched
    if (hasRoleBasedAnchors && totalDynamicAnchorMatched === 0) {
      await recordAuditEvent(
        {
          actorType: "system",
          envelopeId,
          event: "created",
          metadata: {
            anchorFallback: true,
            warning:
              "Nenhuma âncora [[PREFIXO_PAPEL]] encontrada no PDF; aplicado posicionamento fallback.",
          },
        },
        database,
      ).catch(() => undefined);
    }

    const issuedSigningUrls = new Map<string, string>();
    let finalStatus: string = "draft";

    if (dispatchMode === "queued") {
      const queuedAt = Math.floor(Date.now() / 1000);
      await database.query(
        `
          UPDATE public.envelopes
          SET status = 'queued', queued_at = $1, updated_at = $1
          WHERE id = $2
        `,
        [queuedAt, envelopeId],
      );
      finalStatus = "queued";
    } else if (input.send_immediately) {
      const senderUser = await queryOne<{ email: string; name: string }>(
        database,
        `SELECT email, name FROM public."user" WHERE id = $1 LIMIT 1`,
        [auth.userId],
      );

      await sendDraftEnvelope(
        auth.userId,
        envelopeId,
        {
          requestGeolocation: input.request_geolocation,
          requireWhatsappOtp: input.require_whatsapp_otp,
          senderEmail: senderUser?.email ?? "api@signudoc.local",
          senderName: senderUser?.name ?? "SignuDoc API",
        },
        {
          database,
          onLinksIssued: (links) => {
            for (const [signerId, url] of links) {
              issuedSigningUrls.set(signerId, url);
            }
          },
        },
      );
      finalStatus = "sent";
    }

    return NextResponse.json(
      {
        ...(hasAnchorRequests || hasRoleBasedAnchors
          ? { anchor_resolution: anchorResolution }
          : {}),
        batchKey,
        batchLabel,
        dispatchMode,
        externalRef,
        external_id: input.external_id ?? null,
        id: envelopeId,
        metadata: metadataJson,
        signers: savedSigners.signers.map((signer, idx) => ({
          anchorRole:
            sortedSigners[idx]?.anchorRole ??
            sortedSigners[idx]?.anchor_role ??
            null,
          email: signer.email,
          id: signer.id,
          name: signer.name,
          role: signer.role,
          signing_url: issuedSigningUrls.get(signer.id) ?? null,
        })),
        status: finalStatus,
        workspace_id: auth.workspaceId,
      },
      { headers: NO_STORE, status: 201 },
    );
  } catch (error) {
    await deleteDraftEnvelope(auth.userId, envelopeId, { database }).catch(
      () => undefined,
    );

    if (error instanceof EnvelopeMutationError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    const message =
      error instanceof Error
        ? error.message
        : "Não foi possível criar o envelope pela API.";

    return NextResponse.json(
      { error: message },
      { headers: NO_STORE, status: 500 },
    );
  }
}
