import { NextResponse } from "next/server";
import { z } from "zod";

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
  selectAnchorMatches,
  type PdfAnchorMatch,
} from "@/lib/pdf-anchors";
import { normalizeBrazilPhone } from "@/lib/phone";
import { normalizeTaxId } from "@/lib/tax-id";
import { MAX_UPLOAD_SIZE_BYTES } from "@/lib/types/domain";
import { resolveAppUrl } from "@/lib/utils/env";
import type { AuthenticatedWorkspaceApiKey } from "@/lib/workspace-api-keys";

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

const signerInputSchema = z.object({
  anchor_fields: z.array(anchorFieldInputSchema).optional(),
  email: z.string().trim().email("E-mail do signatário inválido."),
  fields: z.array(fieldInputSchema).optional(),
  name: z.string().trim().min(1, "Nome do signatário é obrigatório.").max(160),
  order: z.number().int().positive().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  role: z.enum(["signer", "approver", "witness"]).optional().default("signer"),
  tax_id: z.string().trim().max(32).nullable().optional(),
});

export const workspaceV1CreateEnvelopeSchema = z.object({
  external_id: z.string().trim().min(1).max(160).nullable().optional(),
  fields: z.array(rootAnchorFieldInputSchema).optional(),
  file_name: z.string().trim().min(1).max(255).optional().default("documento.pdf"),
  folder_id: z.string().trim().min(1).nullable().optional(),
  pdf_base64: z.string().trim().min(1, "O campo pdf_base64 é obrigatório."),
  request_geolocation: z.boolean().optional().default(false),
  require_whatsapp_otp: z.boolean().optional().default(false),
  send_immediately: z.boolean().optional().default(true),
  signers: z
    .array(signerInputSchema)
    .min(1, "Informe pelo menos um signatário."),
  tag_ids: z.array(z.string().trim().min(1)).max(30).optional(),
  title: z
    .string()
    .trim()
    .min(1, "O campo title é obrigatório.")
    .max(160, "O título pode ter no máximo 160 caracteres."),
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
  const pdfBytes = decodePdfBase64(input.pdf_base64);

  if (!pdfBytes) {
    return NextResponse.json(
      {
        error:
          "O campo pdf_base64 deve conter um arquivo PDF válido (%PDF-) dentro do limite de tamanho.",
      },
      { headers: NO_STORE, status: 400 },
    );
  }

  const database = getDb();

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
    // Persist external_id and security flags on the envelope.
    await database.query(
      `
        UPDATE envelopes
        SET
          external_id = $1,
          require_whatsapp_otp = $2,
          request_geolocation = $3
        WHERE id = $4
      `,
      [
        input.external_id ?? null,
        input.require_whatsapp_otp,
        input.request_geolocation,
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

    const sortedSigners = [...input.signers].sort(
      (a, b) => (a.order ?? 999) - (b.order ?? 999),
    );

    const savedSigners = await replaceDraftEnvelopeSigners(
      auth.userId,
      envelopeId,
      {
        signers: sortedSigners.map((signer, index) => ({
          email: signer.email,
          name: signer.name,
          phone: signer.phone ? normalizeBrazilPhone(signer.phone) : undefined,
          role: signer.role,
          signingStep: signer.order ?? index + 1,
          taxId: signer.tax_id ? normalizeTaxId(signer.tax_id) : undefined,
        })),
      },
      database,
    );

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
      height: number;
      label?: string;
      page: number;
      required: boolean;
      signerId: string;
      type: "checkbox" | "date" | "initials" | "name" | "signature" | "text";
      width: number;
      x: number;
      y: number;
    }> = [];

    savedSigners.signers.forEach((savedSigner, index) => {
      const sourceSigner = sortedSigners[index];
      const explicitFields = sourceSigner?.fields ?? [];
      const signerAnchorFields = [
        ...(sourceSigner?.anchor_fields ?? []),
        ...(rootAnchorFieldsBySignerIndex.get(index) ?? []),
      ];
      let placedForSigner = 0;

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
        input.send_immediately &&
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
    }

    const issuedSigningUrls = new Map<string, string>();
    let finalStatus: string = "draft";

    if (input.send_immediately) {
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
        ...(hasAnchorRequests ? { anchor_resolution: anchorResolution } : {}),
        external_id: input.external_id ?? null,
        id: envelopeId,
        signers: savedSigners.signers.map((signer) => ({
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
