import { isAdminUser } from "@/lib/auth/admin";
import { getAuthSessionFromHeaders } from "@/lib/auth/server";
import { getDb, queryOne } from "@/lib/db/connection";
import { logRouteError } from "@/lib/security/logging";
import { getRequestPathname } from "@/lib/security/request";
import { readUserAvatar } from "@/lib/user-avatar";

type Context = { params: Promise<{ id: string }> };

async function canViewerSeeUserAvatar(
  viewerUserId: string,
  targetUserId: string,
): Promise<boolean> {
  if (viewerUserId === targetUserId) {
    return true;
  }

  const database = getDb();
  if (await isAdminUser(viewerUserId, database)) {
    return true;
  }

  const shared = await queryOne<{ allowed: number }>(
    database,
    `
      SELECT 1 AS allowed
      FROM public.workspace_members m1
      JOIN public.workspace_members m2
        ON m2.workspace_id = m1.workspace_id
      WHERE m1.user_id = $1
        AND m2.user_id = $2
      LIMIT 1
    `,
    [viewerUserId, targetUserId],
  );

  return Boolean(shared);
}

export async function GET(request: Request, context: Context) {
  const session = await getAuthSessionFromHeaders(request.headers);
  if (!session) {
    return new Response(null, {
      headers: { "cache-control": "private, no-store" },
      status: 401,
    });
  }

  const { id } = await context.params;

  try {
    const allowed = await canViewerSeeUserAvatar(session.user.id, id);
    if (!allowed) {
      return new Response(null, {
        headers: { "cache-control": "private, no-store" },
        status: 403,
      });
    }

    const avatar = await readUserAvatar(id);
    if (!avatar) {
      return new Response(null, {
        headers: { "cache-control": "private, max-age=60" },
        status: 404,
      });
    }

    return new Response(Buffer.from(avatar.bytes), {
      headers: {
        "cache-control": "private, max-age=3600",
        "content-disposition": "inline",
        "content-length": String(avatar.bytes.byteLength),
        "content-security-policy": "default-src 'none'; sandbox",
        "content-type": avatar.contentType,
        "x-content-type-options": "nosniff",
      },
      status: 200,
    });
  } catch (error) {
    logRouteError(error, {
      category: "account",
      message: "Failed to load user avatar.",
      metadata: { targetUserId: id },
      path: getRequestPathname(request),
      userId: session.user.id,
    });

    return new Response(null, {
      headers: { "cache-control": "no-store" },
      status: 500,
    });
  }
}
