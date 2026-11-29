import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { ZodError } from "zod";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import {
  getPublicLinkForTemplate,
  PublicLinkError,
  upsertPublicLinkForTemplate,
} from "@/lib/public-links";
import { resolveAppUrl } from "@/lib/utils/env";

type TemplatePublicLinkContext = {
  params: Promise<{ id: string }>;
};

const NO_STORE = { "cache-control": "private, no-store" };

function buildPublicLinkUrl(slug: string, request: Request): string {
  const baseUrl =
    resolveAppUrl()?.replace(/\/+$/, "") ||
    new URL(request.url).origin.replace(/\/+$/, "");
  return `${baseUrl}/p/${encodeURIComponent(slug)}`;
}

async function buildQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    errorCorrectionLevel: "M",
    margin: 1,
    width: 240,
  });
}

export async function GET(
  request: Request,
  context: TemplatePublicLinkContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) return sessionResult;

  const { id } = await context.params;

  try {
    const link = await getPublicLinkForTemplate(
      sessionResult.user.id,
      id,
      getDb(),
    );

    if (!link) {
      return NextResponse.json(
        { link: null, publicUrl: null, qrCodeDataUrl: null },
        { headers: NO_STORE, status: 200 },
      );
    }

    const publicUrl = buildPublicLinkUrl(link.slug, request);
    const qrCodeDataUrl = await buildQrDataUrl(publicUrl);

    return NextResponse.json(
      { link, publicUrl, qrCodeDataUrl },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    if (error instanceof PublicLinkError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível carregar o link público." },
      { headers: NO_STORE, status: 500 },
    );
  }
}

export async function PUT(
  request: Request,
  context: TemplatePublicLinkContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) return sessionResult;

  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as unknown;

  try {
    const link = await upsertPublicLinkForTemplate(
      sessionResult.user.id,
      id,
      body,
      getDb(),
    );
    const publicUrl = buildPublicLinkUrl(link.slug, request);
    const qrCodeDataUrl = await buildQrDataUrl(publicUrl);

    return NextResponse.json(
      { link, publicUrl, qrCodeDataUrl },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Configuração inválida." },
        { headers: NO_STORE, status: 400 },
      );
    }

    if (error instanceof PublicLinkError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível salvar o link público." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
