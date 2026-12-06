import { NextResponse } from "next/server";

import { recordAdminAuditLog } from "@/lib/admin-audit";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import {
  EnvelopeDocumentAccessError,
  getDraftEnvelopeDocumentForUser,
} from "@/lib/envelopes";
import { resolveEnvelopeViewerAccess } from "@/lib/envelope-access";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import { applyPendingWatermark } from "@/lib/services/pdf-watermark";
import { buildContentDisposition } from "@/lib/services/storage";
import { recordSystemAuditEvent } from "@/lib/services/system-audit";
import { getUserWorkspacePermissions } from "@/lib/workspace-rbac";

type EnvelopeDocumentRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(
  request: Request,
  context: EnvelopeDocumentRouteContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const session = sessionResult;
  const { id } = await context.params;

  try {
    // Its sender's, or, once sent, a teammate's or any administrator's.
    const database = getDb();
    const access = await resolveEnvelopeViewerAccess(
      session.user.id,
      id,
      database,
    );
    if (!access) {
      return NextResponse.json(
        { error: "Envelope não encontrado." },
        {
          headers: { "cache-control": "private, no-store" },
          status: 404,
        },
      );
    }
    if (access.workspaceId) {
      const permissions = await getUserWorkspacePermissions(
        session.user.id,
        access.workspaceId,
        database,
      );
      if (!permissions.has("envelopes.download")) {
        return NextResponse.json(
          {
            error:
              "Você não tem permissão para baixar documentos deste departamento.",
          },
          {
            headers: { "cache-control": "private, no-store" },
            status: 403,
          },
        );
      }
    }
    const document = await getDraftEnvelopeDocumentForUser(
      access.ownerUserId,
      id,
      { database },
    );

    await recordAdminAuditLog(
      {
        action: "document.pdf_viewed",
        actorUserId: session.user.id,
        category: "documents",
        ipAddress: getClientIpAddress(request.headers),
        resourceId: id,
        resourceLabel: document.fileName || id,
        resourceType: "envelope",
        workspaceId: access.workspaceId ?? null,
      },
      database,
    );

    if (access && !access.viewerIsOwner) {
      // An administrator or a teammate opening someone else's document is
      // on record in the install's audit trail, as a download of its files
      // is. No record, no file.
      await recordSystemAuditEvent({
        actorEmail: session.user.email,
        actorUserId: session.user.id,
        event: "envelope_file_downloaded",
        ipAddress: getClientIpAddress(request.headers),
        metadata: {
          envelopeId: id,
          file: "original",
          ownerEmail: access.ownerEmail,
          ownerUserId: access.ownerUserId,
        },
        targetUserId: access.ownerUserId,
        userAgent: request.headers.get("user-agent"),
      });
    }

    const pdfBytes =
      document.status !== "completed"
        ? await applyPendingWatermark(document.body)
        : document.body;
    const responseBody = pdfBytes.slice().buffer as ArrayBuffer;

    const wantsDownload =
      new URL(request.url).searchParams.get("download") === "1";

    return new Response(responseBody, {
      headers: {
        "cache-control": "private, no-store",
        "content-disposition": buildContentDisposition(
          document.fileName,
          wantsDownload ? "attachment" : "inline",
        ),
        "content-length": String(pdfBytes.length),
        "content-type": document.contentType,
        "x-content-type-options": "nosniff",
      },
      status: 200,
    });
  } catch (error) {
    if (error instanceof EnvelopeDocumentAccessError) {
      return NextResponse.json(
        { error: error.message },
        {
          headers: {
            "cache-control": "private, no-store",
          },
          status: error.statusCode,
        },
      );
    }

    logRouteError(error, {
      category: "draft_envelope_document_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while loading a draft envelope document.",
      path: getRequestPathname(request),
      userId: session.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível carregar este documento de rascunho." },
      {
        headers: {
          "cache-control": "private, no-store",
        },
        status: 500,
      },
    );
  }
}
