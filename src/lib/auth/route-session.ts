import { NextResponse } from "next/server";

import { getAuthSessionFromHeaders } from "./server.ts";
import { getDb, queryOne } from "../db/connection.ts";
import { logSecurityEvent } from "../security/logging.ts";
import { getSettings } from "../settings.ts";
import { needsTwoFactorSetup } from "../sign-in-security.ts";
import { getClientIpAddress, getRequestPathname } from "../security/request.ts";
import {
  readEnv,
  resolveAppUrl,
  resolveDeploymentOrigins,
} from "../utils/env.ts";
import { canUserAccessWorkspace } from "../workspaces.ts";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function buildTrustedOrigins(request: Request): Set<string> {
  const origins = new Set<string>();
  const addOrigin = (raw: string | undefined | null) => {
    if (!raw) {
      return;
    }
    try {
      origins.add(new URL(raw).origin.toLowerCase());
    } catch {
      // ignore malformed
    }
  };

  addOrigin(resolveAppUrl());
  addOrigin(readEnv(process.env, "BETTER_AUTH_URL"));
  for (const deploymentOrigin of resolveDeploymentOrigins()) {
    addOrigin(deploymentOrigin);
  }
  addOrigin(request.url);

  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const forwardedProto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  if (forwardedHost) {
    addOrigin(`${forwardedProto}://${forwardedHost}`);
  }

  const directHost = request.headers.get("host")?.split(",")[0]?.trim();
  if (directHost) {
    addOrigin(`${forwardedProto}://${directHost}`);
    if (forwardedProto !== "http") {
      addOrigin(`http://${directHost}`);
    }
  }

  return origins;
}

function isSameOriginMutationAllowed(request: Request): boolean {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) {
    return true;
  }

  const originHeader = request.headers.get("origin")?.trim();
  if (originHeader) {
    try {
      const normalizedOrigin = new URL(originHeader).origin.toLowerCase();
      return buildTrustedOrigins(request).has(normalizedOrigin);
    } catch {
      return false;
    }
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return false;
  }

  return true;
}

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
  if (!isSameOriginMutationAllowed(request)) {
    logSecurityEvent("warn", {
      category: "csrf_origin_mismatch",
      ipAddress: getClientIpAddress(request.headers),
      message: "Blocked a cross-origin mutating session request.",
      path: getRequestPathname(request),
    });

    return NextResponse.json(
      { error: "Origem da requisição não permitida." },
      { status: 403 },
    );
  }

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
