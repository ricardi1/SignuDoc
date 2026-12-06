import { NextResponse } from "next/server";

import { recordAdminAuditLog } from "@/lib/admin-audit";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import {
  applyRateLimit,
  buildRateLimitKey,
} from "@/lib/security/route-controls";
import {
  resetManagedUserPassword,
  UserManagementError,
} from "@/lib/users-management";

const noStore = { "cache-control": "private, no-store" };

type ResetPasswordRouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(
  request: Request,
  context: ResetPasswordRouteContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const rateLimitResponse = await applyRateLimit({
    category: "users_reset_password",
    key: buildRateLimitKey(["users-reset-password", sessionResult.user.id]),
    limit: 20,
    request,
    userId: sessionResult.user.id,
    windowMs: 10 * 60 * 1000,
  });
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => null);

  try {
    await resetManagedUserPassword(sessionResult.user.id, id, body);
    await recordAdminAuditLog({
      action: "user.password_reset",
      actorUserId: sessionResult.user.id,
      category: "users",
      ipAddress: getClientIpAddress(request.headers),
      resourceId: id,
      resourceLabel: id,
      resourceType: "user",
    });
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (error) {
    if (error instanceof UserManagementError) {
      return NextResponse.json(
        { error: error.message },
        { headers: noStore, status: error.statusCode },
      );
    }

    logRouteError(error, {
      category: "users_reset_password_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while resetting managed user password.",
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível redefinir a senha do usuário." },
      { headers: noStore, status: 500 },
    );
  }
}
