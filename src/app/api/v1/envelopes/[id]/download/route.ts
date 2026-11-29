import { NextResponse } from "next/server";

import { getDb, queryOne } from "@/lib/db/connection";
import { applyPendingWatermark } from "@/lib/services/pdf-watermark";
import { createStorageService } from "@/lib/services/storage";
import { authenticateWorkspaceApiKey } from "@/lib/workspace-api-keys";

const NO_STORE = { "cache-control": "private, no-store" };

type DownloadRouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: Request, context: DownloadRouteContext) {
  const auth = await authenticateWorkspaceApiKey(request);

  if (!auth) {
    return NextResponse.json(
      { error: "Chave de API ausente ou inválida." },
      {
        headers: {
          ...NO_STORE,
          "www-authenticate": 'Bearer realm="signudoc"',
        },
        status: 401,
      },
    );
  }

  const { id } = await context.params;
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
    return NextResponse.json(
      { error: "Envelope não encontrado." },
      { headers: NO_STORE, status: 404 },
    );
  }

  if (envelope.workspaceId && envelope.workspaceId !== auth.workspaceId) {
    return NextResponse.json(
      {
        error:
          "Esta chave de API não tem permissão para acessar envelopes de outro departamento.",
      },
      { headers: NO_STORE, status: 403 },
    );
  }

  const storageService = createStorageService();
  const isCompleted = envelope.status === "completed" && Boolean(envelope.signedPdfKey);
  const objectKey = isCompleted
    ? (envelope.signedPdfKey as string)
    : envelope.sourcePdfKey;

  try {
    const stored = await storageService.getObject(objectKey);
    const pdfBytes = isCompleted
      ? stored.body
      : await applyPendingWatermark(stored.body);

    const safeFileName = (envelope.sourcePdfFilename || `${envelope.title}.pdf`)
      .replace(/[^\w.\-() ]+/g, "_")
      .slice(0, 180);
    const finalFileName = safeFileName.toLowerCase().endsWith(".pdf")
      ? safeFileName
      : `${safeFileName}.pdf`;

    return new NextResponse(Buffer.from(pdfBytes), {
      headers: {
        ...NO_STORE,
        "content-disposition": `attachment; filename="${finalFileName}"`,
        "content-length": String(pdfBytes.length),
        "content-type": "application/pdf",
      },
      status: 200,
    });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível carregar o PDF deste envelope." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
