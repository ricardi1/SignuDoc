import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { getDb } from "@/lib/db/connection";
import { PublicLinkError, submitPublicLinkBySlug } from "@/lib/public-links";
import {
  getClientIpAddress,
  getRequestUserAgent,
} from "@/lib/security/request";
import {
  applyPublicLinkRateLimit,
  buildRateLimitKey,
} from "@/lib/security/route-controls";

type PublicLinkSubmitContext = {
  params: Promise<{ slug: string }>;
};

const NO_STORE = { "cache-control": "private, no-store" };

export async function POST(
  request: Request,
  context: PublicLinkSubmitContext,
) {
  const { slug } = await context.params;
  const ipAddress = getClientIpAddress(request.headers);
  const rateLimitResponse = await applyPublicLinkRateLimit({
    category: "public_signing_link_submit",
    key: buildRateLimitKey(["public-link-submit", slug, ipAddress ?? "unknown"]),
    limit: 15,
    message: "Muitas tentativas em sequência. Aguarde alguns minutos.",
    request,
    windowMs: 15 * 60 * 1000,
  });

  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const body = (await request.json().catch(() => null)) as unknown;

  try {
    const result = await submitPublicLinkBySlug(slug, body, {
      database: getDb(),
      ipAddress,
      userAgent: getRequestUserAgent(request.headers),
    });

    return NextResponse.json(result, { headers: NO_STORE, status: 201 });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        {
          error:
            error.issues[0]?.message ??
            "Verifique os dados informados e tente novamente.",
        },
        { headers: NO_STORE, status: 400 },
      );
    }

    if (error instanceof PublicLinkError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível iniciar a assinatura agora. Tente novamente." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
