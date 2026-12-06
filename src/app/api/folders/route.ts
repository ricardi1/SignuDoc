import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import {
  createFolder,
  listFolders,
  OrganizationMutationError,
} from "@/lib/folders-tags";
import { logRouteError } from "@/lib/security/logging";
import { getRequestPathname } from "@/lib/security/request";
import { resolveActiveWorkspaceFromRequest } from "@/lib/workspace-context";

const noStore = { "cache-control": "private, no-store" };

export async function GET(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  try {
    const database = getDb();
    const { activeWorkspace } = await resolveActiveWorkspaceFromRequest(
      sessionResult.user.id,
      request,
      database,
    );
    const folders = await listFolders(database, activeWorkspace.id);
    return NextResponse.json({ folders }, { headers: noStore, status: 200 });
  } catch (error) {
    logRouteError(error, {
      category: "folders",
      message: "Failed to list workspace folders.",
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível carregar as pastas." },
      { headers: noStore, status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const body = (await request.json().catch(() => null)) as unknown;

  try {
    const database = getDb();
    const { activeWorkspace } = await resolveActiveWorkspaceFromRequest(
      sessionResult.user.id,
      request,
      database,
    );
    const folder = await createFolder(body, database, activeWorkspace.id);
    return NextResponse.json({ folder }, { headers: noStore, status: 201 });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Dados da pasta inválidos." },
        { headers: noStore, status: 400 },
      );
    }

    if (error instanceof OrganizationMutationError) {
      return NextResponse.json(
        { error: error.message },
        { headers: noStore, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível criar a pasta." },
      { headers: noStore, status: 500 },
    );
  }
}
