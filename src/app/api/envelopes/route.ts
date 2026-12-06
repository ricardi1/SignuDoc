import { NextResponse } from "next/server";
import { z } from "zod";

import { isAdminUser } from "@/lib/auth/admin";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { parseDashboardStatusChip } from "@/lib/dashboard-envelopes";
import {
  buildCreateEnvelopeResponse,
  createDraftEnvelope,
  getDashboardStatusCounts,
  listAllEnvelopesForAdmin,
  listEnvelopesForUser,
  listTeamEnvelopesForUser,
} from "@/lib/envelopes";
import { getDb } from "@/lib/db/connection";
import { envelopeTitleSchema } from "@/lib/schemas/common";
import { logRouteError } from "@/lib/security/logging";
import {
  applyRateLimit,
  buildRateLimitKey,
} from "@/lib/security/route-controls";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import { DocumentImportError } from "@/lib/services/document-import";
import {
  discardPendingUpload,
  PendingUploadError,
  readPendingUpload,
} from "@/lib/services/pending-uploads";
import {
  createStorageService,
  supportsDirectUploads,
  type StorageService,
} from "@/lib/services/storage";
import { isPendingUploadKey } from "@/lib/services/storage-keys";
import { listTeamsForUser } from "@/lib/teams";
import { MAX_REQUEST_BODY_BYTES } from "@/lib/types/domain";
import { resolveActiveWorkspaceFromRequest } from "@/lib/workspace-context";

export async function GET(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const session = sessionResult;
  const database = getDb();
  const url = new URL(request.url);
  const statusChip = parseDashboardStatusChip(url.searchParams.get("status"));
  const search = (url.searchParams.get("q") ?? "").trim().slice(0, 160);
  const batchKey = (url.searchParams.get("batchKey") ?? "").trim().slice(0, 120);
  const tipoDocumento = (url.searchParams.get("tipoDocumento") ?? "")
    .trim()
    .slice(0, 120);
  const competencia = (url.searchParams.get("competencia") ?? "")
    .trim()
    .slice(0, 40);
  const rawView = (url.searchParams.get("view") ?? "mine").trim().toLowerCase();
  const parsedPage = Number.parseInt(url.searchParams.get("page") ?? "1", 10);
  const page = Number.isSafeInteger(parsedPage) && parsedPage > 1 ? parsedPage : 1;

  try {
    const [{ activeWorkspace }, isAdmin, teams] = await Promise.all([
      resolveActiveWorkspaceFromRequest(session.user.id, request, database),
      isAdminUser(session.user.id, database),
      listTeamsForUser(session.user.id, database),
    ]);

    const scope: "all" | "mine" | "team" =
      rawView === "all" && isAdmin
        ? "all"
        : rawView === "team" && teams.length > 0
          ? "team"
          : "mine";

    const filters = {
      ...(batchKey ? { batchKey } : {}),
      ...(competencia ? { competencia } : {}),
      limit: 48,
      page,
      ...(search ? { search } : {}),
      statusChip,
      ...(tipoDocumento ? { tipoDocumento } : {}),
      workspaceId: activeWorkspace.id,
    };

    const [listResult, counts] = await Promise.all([
      scope === "all"
        ? listAllEnvelopesForAdmin(session.user.id, filters, database)
        : scope === "team"
          ? listTeamEnvelopesForUser(session.user.id, filters, database)
          : listEnvelopesForUser(session.user.id, filters, database),
      getDashboardStatusCounts(
        session.user.id,
        scope,
        activeWorkspace.id,
        database,
      ),
    ]);

    return NextResponse.json(
      {
        counts,
        envelopes: listResult.envelopes,
        hasMore: listResult.hasMore,
        workspaceId: activeWorkspace.id,
      },
      {
        headers: { "cache-control": "private, no-store" },
        status: 200,
      },
    );
  } catch (error) {
    logRouteError(error, {
      category: "envelope_list_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while listing workspace envelopes.",
      path: getRequestPathname(request),
      userId: session.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível carregar os envelopes agora." },
      { headers: { "cache-control": "private, no-store" }, status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const session = sessionResult;
  const rateLimitResponse = await applyRateLimit({
    category: "draft_envelope_create",
    key: buildRateLimitKey(["draft-create", session.user.id]),
    limit: 20,
    request,
    userId: session.user.id,
    windowMs: 10 * 60 * 1000,
  });

  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const isDirectUpload = (request.headers.get("content-type") ?? "")
    .toLowerCase()
    .includes("application/json");
  const draftRequest = isDirectUpload
    ? await readDirectUploadRequest(request, session.user.id)
    : await readFormRequest(request);

  if (draftRequest instanceof Response) {
    return draftRequest;
  }

  try {
    const database = getDb();
    const { activeWorkspace } = await resolveActiveWorkspaceFromRequest(
      session.user.id,
      request,
      database,
    );
    const result = await createDraftEnvelope(
      session.user.id,
      {
        sourcePdf: await draftRequest.readSourcePdf(),
        title: draftRequest.title,
        workspaceId: activeWorkspace.id,
      },
      {
        database,
      },
    );

    return NextResponse.json(buildCreateEnvelopeResponse(result), {
      status: 201,
    });
  } catch (error) {
    if (
      error instanceof DocumentImportError ||
      error instanceof PendingUploadError
    ) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    logRouteError(error, {
      category: "draft_envelope_create_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while creating a draft envelope.",
      path: getRequestPathname(request),
      userId: session.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível criar o envelope de rascunho." },
      { status: 500 },
    );
  } finally {
    await draftRequest.cleanUp();
  }
}

type SourcePdf = {
  body: Uint8Array;
  contentType: string;
  filename: string;
};

type DraftRequest = {
  cleanUp: () => Promise<void>;
  readSourcePdf: () => Promise<SourcePdf>;
  title: string;
};

function invalidRequest(message = "Solicitação de envelope inválida.") {
  return NextResponse.json({ error: message }, { status: 400 });
}

// The PDF arrives in the request itself. Used with local storage; on Vercel
// a request this size would be refused before it reached the app.
async function readFormRequest(
  request: Request,
): Promise<DraftRequest | Response> {
  // A body over the limit is cut short before it gets here, so it could
  // only fail to parse. Say why instead.
  const declaredLength = Number(request.headers.get("content-length"));

  if (declaredLength > MAX_REQUEST_BODY_BYTES) {
    return NextResponse.json(
      { error: "Este arquivo excede o limite de 20 MB." },
      { status: 413 },
    );
  }

  const formData = await request.formData().catch(() => null);

  if (!formData) {
    return invalidRequest(
      "Não foi possível ler o arquivo enviado. Selecione o PDF novamente e tente outra vez.",
    );
  }

  const parsedTitle = envelopeTitleSchema.safeParse(formData.get("title"));
  const uploadedFile = formData.get("file");

  if (!parsedTitle.success) {
    return invalidRequest(parsedTitle.error.issues[0]?.message);
  }

  if (!(uploadedFile instanceof File)) {
    return invalidRequest("Um arquivo PDF é obrigatório.");
  }

  return {
    cleanUp: async () => undefined,
    readSourcePdf: async () => ({
      body: new Uint8Array(await uploadedFile.arrayBuffer()),
      contentType: uploadedFile.type,
      filename: uploadedFile.name,
    }),
    title: parsedTitle.data,
  };
}

const directUploadRequestSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  title: envelopeTitleSchema,
  uploadKey: z.string().min(1).max(512),
});

// The browser has already sent the PDF straight to storage and names where
// it put it. The file is read back and validated like any other upload, and
// the pending copy is deleted whether or not a draft comes out of it.
async function readDirectUploadRequest(
  request: Request,
  userId: string,
): Promise<DraftRequest | Response> {
  if (!supportsDirectUploads()) {
    return invalidRequest("Uploads diretos não estão disponíveis nesta instalação.");
  }

  const parsedRequest = directUploadRequestSchema.safeParse(
    await request.json().catch(() => null),
  );

  if (!parsedRequest.success) {
    const issue = parsedRequest.error.issues[0];

    return invalidRequest(
      issue?.path[0] === "title" ? issue.message : undefined,
    );
  }

  const { filename, title, uploadKey } = parsedRequest.data;

  // Checked here as well as on read, so that nothing outside the user's
  // own pending folder can ever be handed to cleanUp.
  if (!isPendingUploadKey(uploadKey, userId)) {
    return invalidRequest("Referência de upload inválida.");
  }

  // Created on first use, inside the caller's error handling.
  let storageService: StorageService | undefined;

  return {
    cleanUp: async () => {
      if (storageService) {
        await discardPendingUpload({ key: uploadKey, storageService });
      }
    },
    readSourcePdf: async () => {
      storageService = createStorageService();

      return {
        body: await readPendingUpload({
          key: uploadKey,
          storageService,
          userId,
        }),
        contentType: "application/pdf",
        filename,
      };
    },
    title,
  };
}
