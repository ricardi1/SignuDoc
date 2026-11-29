import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import { EnvelopeMutationError, sendDraftEnvelope } from "@/lib/envelopes";
import { sendEnvelopeOptionsSchema } from "@/lib/schemas/envelope";
import { logRouteError } from "@/lib/security/logging";
import {
  applyRateLimit,
  buildRateLimitKey,
} from "@/lib/security/route-controls";
import {
  getClientIpAddress,
  getRequestPathname,
  getRequestUserAgent,
} from "@/lib/security/request";

type EnvelopeSendRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

type SendEnvelopeRequest = {
  expiresInDays?: unknown;
  reminderIntervalDays?: unknown;
  requestGeolocation?: unknown;
  requireWhatsappOtp?: unknown;
  signatureLevel?: unknown;
  permittedUseConfirmed?: boolean;
};

export async function POST(
  request: Request,
  context: EnvelopeSendRouteContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const session = sessionResult;
  const { id } = await context.params;
  const ipAddress = getClientIpAddress(request.headers);
  const rateLimitResponse = await applyRateLimit({
    category: "draft_envelope_send",
    key: buildRateLimitKey(["envelope-send", session.user.id]),
    limit: 10,
    request,
    userId: session.user.id,
    windowMs: 60 * 60 * 1000,
  });

  if (rateLimitResponse) {
    rateLimitResponse.headers.set("cache-control", "private, no-store");
    return rateLimitResponse;
  }

  const body = (await request
    .json()
    .catch(() => null)) as SendEnvelopeRequest | null;

  if (body?.permittedUseConfirmed !== true) {
    return NextResponse.json(
      {
        error:
          "Confirme que este envelope é um contrato comercial comum antes de enviar.",
      },
      { status: 400 },
    );
  }

  const options = sendEnvelopeOptionsSchema.safeParse({
    expiresInDays: body.expiresInDays ?? undefined,
    reminderIntervalDays: body.reminderIntervalDays ?? undefined,
    requestGeolocation: body.requestGeolocation ?? undefined,
    requireWhatsappOtp: body.requireWhatsappOtp ?? undefined,
    signatureLevel: body.signatureLevel ?? undefined,
  });

  if (!options.success) {
    return NextResponse.json(
      {
        error:
          "Escolha um prazo entre 1 e 365 dias a partir de agora, lembretes com intervalo entre 1 e 30 dias e um tipo de assinatura oferecido por esta instalação.",
      },
      { status: 400 },
    );
  }

  try {
    const result = await sendDraftEnvelope(
      session.user.id,
      id,
      {
        expiresInDays: options.data.expiresInDays,
        reminderIntervalDays: options.data.reminderIntervalDays,
        requestGeolocation: options.data.requestGeolocation,
        requireWhatsappOtp: options.data.requireWhatsappOtp,
        signatureLevel: options.data.signatureLevel,
        ipAddress,
        senderEmail: session.user.email,
        senderName:
          typeof session.user.name === "string" && session.user.name.trim()
            ? session.user.name
            : session.user.email,
        userAgent: getRequestUserAgent(request.headers),
      },
      {
        database: getDb(),
      },
    );

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof EnvelopeMutationError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode },
      );
    }

    logRouteError(error, {
      category: "draft_envelope_send_failure",
      ipAddress,
      message: "Unexpected failure while sending an envelope.",
      path: getRequestPathname(request),
      userId: session.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível enviar este envelope." },
      { status: 500 },
    );
  }
}
