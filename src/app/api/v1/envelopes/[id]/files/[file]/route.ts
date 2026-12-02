import { apiError } from "@/lib/api/http";
import { handleApi } from "@/lib/api/route";
import { getDb, queryOne } from "@/lib/db/connection";
import { createDownloadResponse } from "@/lib/download-response";
import { getSenderEnvelopeDownload } from "@/lib/downloads";

type Context = { params: Promise<{ file: string; id: string }> };

const FILE_TYPES = { certificate: "evidence", signed: "signed" } as const;

// The signed PDF (once completed) or the certificate of completion (once
// completed, declined or voided).
export async function GET(request: Request, context: Context) {
  const { file, id } = await context.params;

  return handleApi(
    request,
    "read",
    "api_envelope_file_failure",
    async ({ apiKey }) => {
      // Own keys only, so a name like "constructor" is a 404 too.
      const type = Object.hasOwn(FILE_TYPES, file)
        ? FILE_TYPES[file as keyof typeof FILE_TYPES]
        : undefined;

      if (!type) {
        return apiError(
          404,
          "not_found",
          "Solicite files/signed ou files/certificate.",
        );
      }

      const database = getDb();
      const envelope = await queryOne<{
        userId: string;
        workspaceId: string | null;
      }>(
        database,
        `
          SELECT
            user_id AS "userId",
            workspace_id AS "workspaceId"
          FROM envelopes
          WHERE id = $1
          LIMIT 1
        `,
        [id],
      );

      if (!envelope) {
        return apiError(404, "not_found", "Envelope não encontrado.");
      }

      if (
        apiKey.workspaceId &&
        envelope.workspaceId &&
        envelope.workspaceId !== apiKey.workspaceId
      ) {
        return apiError(
          403,
          "forbidden",
          "Esta chave de API não tem permissão para acessar envelopes de outro departamento.",
        );
      }

      return createDownloadResponse(
        await getSenderEnvelopeDownload(envelope.userId, id, type, {
          database,
        }),
      );
    },
  );
}
