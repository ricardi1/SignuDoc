import { apiError, apiJson } from "@/lib/api/http";
import {
  getApiEnvelope,
  resolveEnvelopeOwnerForApiKey,
} from "@/lib/api/envelopes";
import { handleApi } from "@/lib/api/route";
import { deleteDraftEnvelope } from "@/lib/envelopes";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const { id } = await context.params;

  return handleApi(
    request,
    "read",
    "api_envelope_read_failure",
    async ({ actor, apiKey }) => {
      const envelope = await getApiEnvelope(actor.userId, id, undefined, {
        allowAnyOwner: !apiKey.workspaceId,
        workspaceId: apiKey.workspaceId,
      });

      return envelope
        ? apiJson(envelope)
        : apiError(404, "not_found", "Envelope não encontrado.");
    },
  );
}

// Deletes a draft. A sent envelope is voided instead, and kept.
export async function DELETE(request: Request, context: Context) {
  const { id } = await context.params;

  return handleApi(
    request,
    "write",
    "api_envelope_delete_failure",
    async ({ actor, apiKey }) => {
      const owner = await resolveEnvelopeOwnerForApiKey(
        id,
        actor.userId,
        apiKey.workspaceId,
      );

      if (!owner) {
        return apiError(404, "not_found", "Envelope não encontrado.");
      }

      const envelope = await getApiEnvelope(owner.userId, id, undefined, {
        allowAnyOwner: !apiKey.workspaceId,
        workspaceId: apiKey.workspaceId,
      });

      if (!envelope) {
        return apiError(404, "not_found", "Envelope não encontrado.");
      }

      if (envelope.status !== "draft") {
        return apiError(
          409,
          "wrong_state",
          "Somente um rascunho pode ser excluído. Cancele um envelope enviado em vez disso.",
        );
      }

      await deleteDraftEnvelope(owner.userId, id);

      return apiJson({ deleted: true, id, object: "envelope" });
    },
  );
}
