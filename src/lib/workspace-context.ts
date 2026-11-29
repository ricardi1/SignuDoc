import { cookies } from "next/headers";

import { type DbExecutor, getDb } from "./db/connection.ts";
import {
  ACTIVE_WORKSPACE_COOKIE,
  type ActiveWorkspaceContext,
  resolveActiveWorkspaceForUser,
} from "./workspaces.ts";

export function readWorkspaceCookieFromHeader(
  cookieHeader: string | null,
): string | null {
  if (!cookieHeader) {
    return null;
  }

  const prefix = `${ACTIVE_WORKSPACE_COOKIE}=`;
  const parts = cookieHeader.split(";");

  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      const value = trimmed.slice(prefix.length).trim();
      try {
        return decodeURIComponent(value) || null;
      } catch {
        return value || null;
      }
    }
  }

  return null;
}

export async function resolveActiveWorkspaceFromCookies(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<ActiveWorkspaceContext> {
  let requestedId: string | null = null;

  try {
    const cookieStore = await cookies();
    requestedId = cookieStore.get(ACTIVE_WORKSPACE_COOKIE)?.value ?? null;
  } catch {
    requestedId = null;
  }

  return resolveActiveWorkspaceForUser(userId, requestedId, database);
}

export async function resolveActiveWorkspaceFromRequest(
  userId: string,
  request: Request,
  database: DbExecutor = getDb(),
): Promise<ActiveWorkspaceContext> {
  const requestedId = readWorkspaceCookieFromHeader(
    request.headers.get("cookie"),
  );

  return resolveActiveWorkspaceForUser(userId, requestedId, database);
}
