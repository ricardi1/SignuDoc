import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import {
  applyRateLimit,
  buildRateLimitKey,
} from "@/lib/security/route-controls";
import { duplicateTemplateForUser, TemplateError } from "@/lib/templates";

type DuplicateTemplateContext = {
  params: Promise<{ id: string }>;
};

const NO_STORE = { "cache-control": "private, no-store" };

export async function POST(
  request: Request,
  context: DuplicateTemplateContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;
  const rateLimitResponse = await applyRateLimit({
    category: "template_duplicate",
    key: buildRateLimitKey(["template-duplicate", sessionResult.user.id]),
    limit: 30,
    request,
    userId: sessionResult.user.id,
    windowMs: 15 * 60 * 1000,
  });
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const duplicated = await duplicateTemplateForUser(
      sessionResult.user.id,
      id,
      { database: getDb() },
    );
    return NextResponse.json(
      { template: duplicated },
      { headers: NO_STORE, status: 201 },
    );
  } catch (error) {
    if (error instanceof TemplateError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    logRouteError(error, {
      category: "template_duplicate_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while duplicating template.",
      metadata: { templateId: id },
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível duplicar este modelo agora." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
