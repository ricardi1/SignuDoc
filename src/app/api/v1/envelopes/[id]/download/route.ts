import { NextResponse } from "next/server";

import { apiError } from "@/lib/api/http";
import { handleApi } from "@/lib/api/route";
import { getDb, queryOne } from "@/lib/db/connection";
import { logRouteError } from "@/lib/security/logging";
import { getRequestPathname } from "@/lib/security/request";
import { applyPendingWatermark } from "@/lib/services/pdf-watermark";
import {
  buildContentDisposition,
  createStorageService,
} from "@/lib/services/storage";

const NO_STORE = { "cache-control": "private, no-store" };

type DownloadRouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: Request, context: DownloadRouteContext) {
  const { id } = await context.params;

  return handleApi(
    request,
    "read",
    "api_envelope_download_failure",
    async ({ apiKey }) => {
      const database = getDb();

      const envelope = await queryOne<{
        id: string;
        signedPdfKey: string | null;
        sourcePdfFilename: string;
        sourcePdfKey: string;
        status: string;
        title: string;
        workspaceId: string | null;
      }>(
        database,
        `
          SELECT
            id,
            title,
            status,
            workspace_id AS "workspaceId",
            source_pdf_key AS "sourcePdfKey",
            source_pdf_filename AS "sourcePdfFilename",
            signed_pdf_key AS "signedPdfKey"
          FROM envelopes
          WHERE id = $1
          LIMIT 1
        `,
        [id],
      );

      if (!envelope) {
        return apiError(404, "not_found", "Envelope não encontrado.");
      }

      if (apiKey.workspaceId && envelope.workspaceId !== apiKey.workspaceId) {
        return apiError(404, "not_found", "Envelope não encontrado.");
      }

      const storageService = createStorageService();
      const isCompleted =
        envelope.status === "completed" && Boolean(envelope.signedPdfKey);
      const objectKey = isCompleted
        ? (envelope.signedPdfKey as string)
        : envelope.sourcePdfKey;

      try {
        const stored = await storageService.getObject(objectKey);
        const pdfBytes = isCompleted
          ? stored.body
          : await applyPendingWatermark(stored.body);

        const rawName = (
          envelope.sourcePdfFilename || `${envelope.title}.pdf`
        ).slice(0, 180);
        const finalFileName = rawName.toLowerCase().endsWith(".pdf")
          ? rawName
          : `${rawName}.pdf`;

        return new NextResponse(Buffer.from(pdfBytes), {
          headers: {
            ...NO_STORE,
            "content-disposition": buildContentDisposition(
              finalFileName,
              "attachment",
            ),
            "content-length": String(pdfBytes.length),
            "content-type": "application/pdf",
          },
          status: 200,
        });
      } catch (error) {
        logRouteError(error, {
          category: "api_v1",
          message: "Failed to load envelope PDF for API download.",
          metadata: { envelopeId: id, isCompleted },
          path: getRequestPathname(request),
        });

        return apiError(
          500,
          "internal_error",
          "Não foi possível carregar o PDF deste envelope.",
        );
      }
    },
  );
}
