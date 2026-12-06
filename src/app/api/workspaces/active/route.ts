import { NextResponse } from "next/server";
import { z } from "zod";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import { resolveAppUrl } from "@/lib/utils/env";
import { resolveActiveWorkspaceFromRequest } from "@/lib/workspace-context";
import {
  ACTIVE_WORKSPACE_COOKIE,
  canUserAccessWorkspace,
  listAccessibleWorkspacesForUser,
  resolveActiveWorkspaceForUser,
} from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

const selectWorkspaceSchema = z
  .object({
    companyId: z.string().trim().min(1).optional(),
    workspaceId: z.string().trim().min(1).optional(),
  })
  .refine((v) => Boolean(v.workspaceId || v.companyId), {
    message: "Informe a empresa ou o departamento.",
  });

export async function GET(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const context = await resolveActiveWorkspaceFromRequest(
    sessionResult.user.id,
    request,
    getDb(),
  );

  return NextResponse.json(context, { headers: NO_STORE, status: 200 });
}

export async function POST(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Solicitação inválida." },
      { headers: NO_STORE, status: 400 },
    );
  }

  const parsed = selectWorkspaceSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Departamento inválido." },
      { headers: NO_STORE, status: 400 },
    );
  }

  const database = getDb();
  let targetWorkspaceId = parsed.data.workspaceId ?? null;

  if (!targetWorkspaceId && parsed.data.companyId) {
    const accessible = await listAccessibleWorkspacesForUser(
      sessionResult.user.id,
      database,
    );
    const firstInCompany = accessible.workspaces.find(
      (w) => w.companyId === parsed.data.companyId,
    );
    if (!firstInCompany) {
      return NextResponse.json(
        { error: "Você não tem acesso a nenhum departamento ativo desta empresa." },
        { headers: NO_STORE, status: 403 },
      );
    }
    targetWorkspaceId = firstInCompany.id;
  }

  if (!targetWorkspaceId) {
    return NextResponse.json(
      { error: "Departamento inválido." },
      { headers: NO_STORE, status: 400 },
    );
  }

  const allowed = await canUserAccessWorkspace(
    sessionResult.user.id,
    targetWorkspaceId,
    database,
  );

  if (!allowed) {
    return NextResponse.json(
      { error: "Você não tem acesso a este departamento." },
      { headers: NO_STORE, status: 403 },
    );
  }

  const context = await resolveActiveWorkspaceForUser(
    sessionResult.user.id,
    targetWorkspaceId,
    database,
  );

  const response = NextResponse.json(context, {
    headers: NO_STORE,
    status: 200,
  });

  response.cookies.set(ACTIVE_WORKSPACE_COOKIE, context.activeWorkspace.id, {
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
    sameSite: "lax",
    secure: resolveAppUrl()?.startsWith("https://") ?? false,
  });

  return response;
}
