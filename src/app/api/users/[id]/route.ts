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
  getManagedUserForActor,
  updateManagedUser,
  UserManagementError,
} from "@/lib/users-management";

const noStore = { "cache-control": "private, no-store" };

type UserRouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: Request, context: UserRouteContext) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;

  try {
    const data = await getManagedUserForActor(sessionResult.user.id, id);
    return NextResponse.json(data, { headers: noStore });
  } catch (error) {
    if (error instanceof UserManagementError) {
      return NextResponse.json(
        { error: error.message },
        { headers: noStore, status: error.statusCode },
      );
    }

    logRouteError(error, {
      category: "users_get_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while loading managed user.",
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível carregar os dados do usuário." },
      { headers: noStore, status: 500 },
    );
  }
}

export async function PATCH(request: Request, context: UserRouteContext) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const rateLimitResponse = await applyRateLimit({
    category: "users_update",
    key: buildRateLimitKey(["users-update", sessionResult.user.id]),
    limit: 60,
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
    const user = await updateManagedUser(sessionResult.user.id, id, body);
    await recordAdminAuditLog({
      action: user.active === false ? "user.deactivated" : "user.updated",
      actorUserId: sessionResult.user.id,
      category: "users",
      ipAddress: getClientIpAddress(request.headers),
      metadata: { active: user.active },
      resourceId: user.id,
      resourceLabel: user.name || user.email,
      resourceType: "user",
    });
    return NextResponse.json({ user }, { headers: noStore });
  } catch (error) {
    if (error instanceof UserManagementError) {
      return NextResponse.json(
        { error: error.message },
        { headers: noStore, status: error.statusCode },
      );
    }

    logRouteError(error, {
      category: "users_update_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while updating managed user.",
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível salvar as alterações do usuário." },
      { headers: noStore, status: 500 },
    );
  }
}
