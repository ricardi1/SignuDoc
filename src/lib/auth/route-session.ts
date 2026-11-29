import { NextResponse } from "next/server";

import { getAuthSessionFromHeaders } from "./server.ts";
import { getDb, queryOne } from "../db/connection.ts";
import { logSecurityEvent } from "../security/logging.ts";
import { getSettings } from "../settings.ts";
import { needsTwoFactorSetup } from "../sign-in-security.ts";
import { getClientIpAddress, getRequestPathname } from "../security/request.ts";
import { canUserAccessWorkspace } from "../workspaces.ts";

async function checkRouteWorkspaceAccess(
  userId: string,
  pathname: string,
): Promise<boolean> {
  const envelopeMatch = /^\/api\/envelopes\/([^/]+)(?:\/|$)/.exec(pathname);
  if (envelopeMatch?.[1]) {
    const row = await queryOne<{ workspaceId: string | null }>(
      getDb(),
      `SELECT workspace_id AS "workspaceId" FROM envelopes WHERE id = $1 LIMIT 1`,
      [decodeURIComponent(envelopeMatch[1])],
    );
    if (row && !(await canUserAccessWorkspace(userId, row.workspaceId))) {
      return false;
    }
    return true;
  }

  const templateMatch = /^\/api\/templates\/([^/]+)(?:\/|$)/.exec(pathname);
  if (templateMatch?.[1]) {
    const row = await queryOne<{ workspaceId: string | null }>(
      getDb(),
      `SELECT workspace_id AS "workspaceId" FROM templates WHERE id = $1 LIMIT 1`,
      [decodeURIComponent(templateMatch[1])],
    );
    if (row && !(await canUserAccessWorkspace(userId, row.workspaceId))) {
      return false;
    }
    return true;
  }

  const folderMatch = /^\/api\/folders\/([^/]+)(?:\/|$)/.exec(pathname);
  if (folderMatch?.[1]) {
    const row = await queryOne<{ workspaceId: string | null }>(
      getDb(),
      `SELECT workspace_id AS "workspaceId" FROM folders WHERE id = $1 LIMIT 1`,
      [decodeURIComponent(folderMatch[1])],
    );
    if (row && !(await canUserAccessWorkspace(userId, row.workspaceId))) {
      return false;
    }
    return true;
  }

  const tagMatch = /^\/api\/tags\/([^/]+)(?:\/|$)/.exec(pathname);
  if (tagMatch?.[1]) {
    const row = await queryOne<{ workspaceId: string | null }>(
      getDb(),
      `SELECT workspace_id AS "workspaceId" FROM tags WHERE id = $1 LIMIT 1`,
      [decodeURIComponent(tagMatch[1])],
    );
    if (row && !(await canUserAccessWorkspace(userId, row.workspaceId))) {
      return false;
    }
    return true;
  }

  return true;
}

export async function requireVerifiedSenderSession(request: Request) {
  const session = await getAuthSessionFromHeaders(request.headers);

  if (!session) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  if (session.user.emailVerified === true) {
    if (await needsTwoFactorSetup(await getSettings(), session.user)) {
      return NextResponse.json(
        { error: "Configure a verificação em duas etapas antes de continuar." },
        { status: 403 },
      );
    }

    const pathname = getRequestPathname(request);
    if (!(await checkRouteWorkspaceAccess(session.user.id, pathname))) {
      return NextResponse.json(
        {
          error:
            "Você não tem permissão para acessar recursos deste departamento.",
        },
        { status: 403 },
      );
    }

    return session;
  }

  logSecurityEvent("warn", {
    category: "email_verification_required",
    ipAddress: getClientIpAddress(request.headers),
    message: "Blocked an authenticated sender action for an unverified user.",
    path: getRequestPathname(request),
    userId: session.user.id,
  });

  return NextResponse.json(
    {
      error: "Verifique seu endereço de e-mail antes de continuar.",
    },
    { status: 403 },
  );
}
