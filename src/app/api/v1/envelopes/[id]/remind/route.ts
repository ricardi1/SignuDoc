import { apiError, apiJson } from "@/lib/api/http";
import {
  getApiEnvelope,
  resolveEnvelopeOwnerForApiKey,
} from "@/lib/api/envelopes";
import { handleApi } from "@/lib/api/route";
import { sendManualEnvelopeNudge } from "@/lib/reminders";

type Context = { params: Promise<{ id: string }> };

// Emails a reminder to each signer whose turn it is, under the same limit as
// the reminder button in the web app.
export async function POST(request: Request, context: Context) {
  const { id } = await context.params;

  return handleApi(
    request,
    "write",
    "api_envelope_remind_failure",
    async ({ actor, apiKey }) => {
      const owner = await resolveEnvelopeOwnerForApiKey(
        id,
        actor.userId,
        apiKey.workspaceId,
      );

      if (!owner) {
        return apiError(404, "not_found", "Envelope não encontrado.");
      }

      await sendManualEnvelopeNudge(owner.userId, id, {
        ipAddress: actor.ipAddress,
        senderEmail: actor.email,
        senderName: actor.name.trim() ? actor.name : actor.email,
        userAgent: actor.userAgent,
      });

      const envelope = await getApiEnvelope(owner.userId, id, undefined, {
        allowAnyOwner: !apiKey.workspaceId,
        workspaceId: apiKey.workspaceId,
      });

      return envelope
        ? apiJson(envelope)
        : apiError(404, "not_found", "Envelope não encontrado.");
    },
  );
}
