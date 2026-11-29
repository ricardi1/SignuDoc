import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import {
  deleteFolder,
  OrganizationMutationError,
  updateFolder,
} from "@/lib/folders-tags";

const noStore = { "cache-control": "private, no-store" };

type FolderRouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: Request, context: FolderRouteContext) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as unknown;

  try {
    const folder = await updateFolder(id, body, getDb(), sessionResult.user.id);
    return NextResponse.json({ folder }, { headers: noStore, status: 200 });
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
      { error: "Não foi possível atualizar a pasta." },
      { headers: noStore, status: 500 },
    );
  }
}

export async function DELETE(request: Request, context: FolderRouteContext) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;

  try {
    await deleteFolder(id, getDb(), sessionResult.user.id);
    return NextResponse.json({ ok: true }, { headers: noStore, status: 200 });
  } catch (error) {
    if (error instanceof OrganizationMutationError) {
      return NextResponse.json(
        { error: error.message },
        { headers: noStore, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível excluir a pasta." },
      { headers: noStore, status: 500 },
    );
  }
}
