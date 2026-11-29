import { NextResponse } from "next/server";

import { getDb } from "@/lib/db/connection";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress } from "@/lib/security/request";
import {
  applyPublicLinkRateLimit,
  buildRateLimitKey,
} from "@/lib/security/route-controls";
import {
  MAX_ATTACHMENT_SIZE_BYTES,
  SignerAttachmentError,
} from "@/lib/signer-attachments";
import {
  SigningAccessError,
  SigningVerificationRequiredError,
  uploadSignerAttachmentForToken,
} from "@/lib/signing";
import {
  verificationRequiredResponse,
  verifiedMethodsForRequest,
} from "@/lib/signing-route";

type AttachmentUploadContext = {
  params: Promise<{
    attachmentId: string;
    token: string;
  }>;
};

const NO_STORE = { "cache-control": "private, no-store" };

export async function POST(
  request: Request,
  context: AttachmentUploadContext,
) {
  const { attachmentId, token } = await context.params;
  const rateLimitResponse = await applyPublicLinkRateLimit({
    category: "signing_attachment_upload",
    key: buildRateLimitKey(["signing-attachment", token]),
    limit: 20,
    request,
    windowMs: 15 * 60 * 1000,
  });

  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (declaredLength > MAX_ATTACHMENT_SIZE_BYTES + 1024 * 1024) {
    return NextResponse.json(
      { error: "O anexo excede o limite máximo de 10 MB." },
      { headers: NO_STORE, status: 413 },
    );
  }

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");

  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Selecione um arquivo PDF, JPG ou PNG para enviar." },
      { headers: NO_STORE, status: 400 },
    );
  }

  try {
    const body = new Uint8Array(await file.arrayBuffer());
    const attachment = await uploadSignerAttachmentForToken(
      token,
      attachmentId,
      {
        body,
        fileName: file.name,
        mimeType: file.type,
      },
      {
        database: getDb(),
        verifiedMethods: verifiedMethodsForRequest(token, request),
      },
    );

    return NextResponse.json(
      {
        attachment: {
          fileName: attachment.fileName,
          fileSize: attachment.fileSize,
          id: attachment.id,
          label: attachment.label,
          mimeType: attachment.mimeType,
          required: attachment.required,
          sha256Hash: attachment.sha256Hash,
          uploadedAt: attachment.uploadedAt,
        },
      },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    if (error instanceof SigningVerificationRequiredError) {
      return verificationRequiredResponse(error);
    }

    if (error instanceof SigningAccessError) {
      return NextResponse.json(
        { error: error.message, state: error.state },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    if (error instanceof SignerAttachmentError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    logRouteError(error, {
      category: "signing_attachment_upload_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while uploading a signer attachment.",
      path: request.url,
    });

    return NextResponse.json(
      { error: "Não foi possível enviar o anexo agora. Tente novamente." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
