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
  createManagedUser,
  listManagedUsersForActor,
  UserManagementError,
} from "@/lib/users-management";

const noStore = { "cache-control": "private, no-store" };

export async function GET(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  try {
    const url = new URL(request.url);
    const data = await listManagedUsersForActor(sessionResult.user.id, {
      companyId: url.searchParams.get("companyId") ?? undefined,
      profile: url.searchParams.get("profile") ?? undefined,
      search: url.searchParams.get("search") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
    });

    return NextResponse.json(data, { headers: noStore });
  } catch (error) {
    if (error instanceof UserManagementError) {
      return NextResponse.json(
        { error: error.message },
        { headers: noStore, status: error.statusCode },
      );
    }

    logRouteError(error, {
      category: "users_list_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while listing managed users.",
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível carregar a lista de usuários." },
      { headers: noStore, status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const rateLimitResponse = await applyRateLimit({
    category: "users_create",
    key: buildRateLimitKey(["users-create", sessionResult.user.id]),
    limit: 30,
    request,
    userId: sessionResult.user.id,
    windowMs: 10 * 60 * 1000,
  });
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  const body = await request.json().catch(() => null);

  try {
    const user = await createManagedUser(sessionResult.user.id, body);
    await recordAdminAuditLog({
      action: "user.created",
      actorUserId: sessionResult.user.id,
      category: "users",
      ipAddress: getClientIpAddress(request.headers),
      resourceId: user.id,
      resourceLabel: user.name || user.email,
      resourceType: "user",
    });
    return NextResponse.json({ user }, { headers: noStore, status: 201 });
  } catch (error) {
    if (error instanceof UserManagementError) {
      return NextResponse.json(
        { error: error.message },
        { headers: noStore, status: error.statusCode },
      );
    }

    logRouteError(error, {
      category: "users_create_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while creating managed user.",
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível cadastrar o usuário." },
      { headers: noStore, status: 500 },
    );
  }
}
