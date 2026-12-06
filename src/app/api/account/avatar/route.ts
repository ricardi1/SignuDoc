import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { logRouteError } from "@/lib/security/logging";
import { getRequestPathname } from "@/lib/security/request";
import {
  MAX_AVATAR_BYTES,
  removeUserAvatar,
  saveUserAvatar,
  UserAvatarError,
} from "@/lib/user-avatar";

const NO_STORE = { "cache-control": "private, no-store" };

export async function POST(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Escolha uma imagem para enviar." },
        { headers: NO_STORE, status: 400 },
      );
    }

    if (file.size > MAX_AVATAR_BYTES) {
      return NextResponse.json(
        { error: "A foto de perfil deve ter no máximo 2 MB." },
        { headers: NO_STORE, status: 413 },
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await saveUserAvatar(sessionResult.user.id, bytes);

    return NextResponse.json(
      { avatarUrl: result.avatarUrl },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    if (error instanceof UserAvatarError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    logRouteError(error, {
      category: "account",
      message: "Failed to save account avatar.",
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível salvar a foto de perfil." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  try {
    await removeUserAvatar(sessionResult.user.id);
    return NextResponse.json(
      { avatarUrl: null },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    logRouteError(error, {
      category: "account",
      message: "Failed to remove account avatar.",
      path: getRequestPathname(request),
      userId: sessionResult.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível remover a foto de perfil." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
