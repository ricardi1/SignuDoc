import { NextResponse } from "next/server";

import { MAX_LOGO_BYTES } from "@/lib/branding";
import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import {
  BrandLogoError,
  removeWorkspaceBrandLogo,
  saveWorkspaceBrandLogo,
} from "@/lib/workspace-settings";
import { WorkspaceError } from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;

  try {
    const formData = await request.formData();
    const file = formData.get("logo");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Escolha uma imagem para enviar." },
        { headers: NO_STORE, status: 400 },
      );
    }

    if (file.size > MAX_LOGO_BYTES) {
      return NextResponse.json(
        { error: "O logotipo deve ter 512 KB ou menos." },
        { headers: NO_STORE, status: 413 },
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await saveWorkspaceBrandLogo(
      sessionResult.user.id,
      id,
      bytes,
    );

    return NextResponse.json(
      { logoUrl: result.logoUrl },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    if (error instanceof WorkspaceError || error instanceof BrandLogoError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível salvar o logotipo do departamento." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function DELETE(request: Request, context: Context) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;

  try {
    await removeWorkspaceBrandLogo(sessionResult.user.id, id);
    return NextResponse.json({ logoUrl: null }, { headers: NO_STORE, status: 200 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível remover o logotipo do departamento." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
