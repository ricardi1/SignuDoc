import { NextResponse } from "next/server";

import { getDb } from "@/lib/db/connection";
import { logRouteError } from "@/lib/security/logging";
import {
  applyPublicLinkRateLimit,
  buildRateLimitKey,
} from "@/lib/security/route-controls";
import { getClientIpAddress } from "@/lib/security/request";
import {
  SigningAccessError,
  SigningMutationError,
  sendSignerWhatsappOtp,
} from "@/lib/signing";

type WhatsappOtpRouteContext = {
  params: Promise<{
    token: string;
  }>;
};

const NO_STORE = { "cache-control": "private, no-store" };

export async function POST(
  request: Request,
  context: WhatsappOtpRouteContext,
) {
  const { token } = await context.params;
  const rateLimitResponse = await applyPublicLinkRateLimit({
    category: "signing_whatsapp_otp",
    key: buildRateLimitKey(["signing-whatsapp-otp", token]),
    limit: 5,
    message: "Vários códigos já foram enviados. Verifique seu WhatsApp.",
    request,
    windowMs: 60 * 60 * 1000,
  });

  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    return NextResponse.json(
      await sendSignerWhatsappOtp(token, { database: getDb() }),
      { headers: NO_STORE },
    );
  } catch (error) {
    if (error instanceof SigningMutationError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    if (error instanceof SigningAccessError) {
      return NextResponse.json(
        { error: error.message, state: error.state },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    logRouteError(error, {
      category: "signing_whatsapp_otp_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while sending a signer WhatsApp OTP.",
      path: request.url,
    });

    return NextResponse.json(
      { error: "Não foi possível enviar o código via WhatsApp agora." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
