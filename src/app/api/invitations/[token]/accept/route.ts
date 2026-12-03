import { NextResponse } from "next/server";

import { getAuth, getAuthSessionFromHeaders } from "@/lib/auth/server";
import { getDb } from "@/lib/db/connection";
import { resolveAppUrl } from "@/lib/utils/env";
import {
  acceptInvitationForExistingUser,
  acceptInvitationWithNewAccount,
} from "@/lib/workspace-invitations";
import { ACTIVE_WORKSPACE_COOKIE, WorkspaceError } from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

type AcceptInviteContext = {
  params: Promise<{ token: string }>;
};

export async function POST(request: Request, context: AcceptInviteContext) {
  const { token } = await context.params;
  const session = await getAuthSessionFromHeaders(request.headers);
  const database = getDb();

  try {
    if (session) {
      const { workspaceId } = await acceptInvitationForExistingUser(
        token,
        session.user.id,
        session.user.email,
        database,
      );

      const response = NextResponse.json(
        { ok: true, redirectUrl: "/dashboard", workspaceId },
        { headers: NO_STORE, status: 200 },
      );

      response.cookies.set(ACTIVE_WORKSPACE_COOKIE, workspaceId, {
        httpOnly: true,
        maxAge: 60 * 60 * 24 * 365,
        path: "/",
        sameSite: "lax",
        secure: resolveAppUrl()?.startsWith("https://") ?? false,
      });

      return response;
    }

    const body = (await request.json().catch(() => null)) as {
      name?: string;
      password?: string;
    } | null;

    const created = await acceptInvitationWithNewAccount(token, body, database);

    // Issue official Better Auth session cookie for the newly created user
    const signInResponse = await getAuth().api.signInEmail({
      asResponse: true,
      body: {
        email: created.email,
        password: body?.password ?? "",
      },
      headers: request.headers,
    });

    const response = NextResponse.json(
      { ok: true, redirectUrl: "/dashboard", workspaceId: created.workspaceId },
      { headers: NO_STORE, status: 201 },
    );

    const setCookies =
      typeof signInResponse.headers.getSetCookie === "function"
        ? signInResponse.headers.getSetCookie()
        : [];
    for (const cookieStr of setCookies) {
      response.headers.append("set-cookie", cookieStr);
    }

    response.cookies.set(ACTIVE_WORKSPACE_COOKIE, created.workspaceId, {
      httpOnly: true,
      maxAge: 60 * 60 * 24 * 365,
      path: "/",
      sameSite: "lax",
      secure: resolveAppUrl()?.startsWith("https://") ?? false,
    });

    return response;
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível aceitar o convite agora." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
