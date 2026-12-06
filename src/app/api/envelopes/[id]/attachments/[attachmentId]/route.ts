import { NextResponse } from "next/server";

import { recordAdminAuditLog } from "@/lib/admin-audit";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import { resolveEnvelopeViewerAccess } from "@/lib/envelope-access";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import { getAttachmentForEnvelope } from "@/lib/signer-attachments";
import {
  buildContentDisposition,
  createStorageService,
} from "@/lib/services/storage";

type AttachmentDownloadContext = {
  params: Promise<{
    attachmentId: string;
    id: string;
  }>;
};

const NO_STORE = { "cache-control": "private, no-store" };

export async function GET(
  request: Request,
  context: AttachmentDownloadContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const session = sessionResult;
  const { attachmentId, id } = await context.params;
  const database = getDb();

  try {
    const access = await resolveEnvelopeViewerAccess(
      session.user.id,
      id,
      database,
    );

    if (!access) {
      return NextResponse.json(
        { error: "Envelope não encontrado." },
        { headers: NO_STORE, status: 404 },
      );
    }

    const attachment = await getAttachmentForEnvelope(id, attachmentId, database);

    if (!attachment || !attachment.blobUrl) {
      return NextResponse.json(
        { error: "Anexo não encontrado ou ainda não enviado." },
        { headers: NO_STORE, status: 404 },
      );
    }

    const storageService = createStorageService();
    const object = await storageService.getObject(attachment.blobUrl);
    const responseBody = object.body.slice().buffer as ArrayBuffer;

    await recordAdminAuditLog(
      {
        action: "document.attachment_downloaded",
        actorUserId: session.user.id,
        category: "documents",
        ipAddress: getClientIpAddress(request.headers),
        metadata: { attachmentId, envelopeId: id },
        resourceId: attachmentId,
        resourceLabel: attachment.label || attachment.fileName || attachmentId,
        resourceType: "signer_attachment",
        workspaceId: access.workspaceId ?? null,
      },
      database,
    );

    return new Response(responseBody, {
      headers: {
        ...NO_STORE,
        "content-disposition": buildContentDisposition(
          attachment.fileName ?? "anexo",
          "attachment",
        ),
        "content-length": String(object.body.length),
        "content-type":
          attachment.mimeType ??
          object.contentType ??
          "application/octet-stream",
        "x-content-type-options": "nosniff",
      },
      status: 200,
    });
  } catch (error) {
    logRouteError(error, {
      category: "envelope",
      message: "Failed to download envelope attachment.",
      metadata: { attachmentId, envelopeId: id },
      path: getRequestPathname(request),
      userId: session.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível baixar o anexo agora." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
