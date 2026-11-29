import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import {
  OrganizationMutationError,
  setEnvelopeOrganization,
} from "@/lib/folders-tags";

const noStore = { "cache-control": "private, no-store" };

type EnvelopeOrganizationRouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(
  request: Request,
  context: EnvelopeOrganizationRouteContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const session = sessionResult;
  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as unknown;

  try {
    const organization = await setEnvelopeOrganization(
      session.user.id,
      id,
      body,
      getDb(),
    );

    return NextResponse.json(
      { organization },
      { headers: noStore, status: 200 },
    );
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        {
          error:
            error.issues[0]?.message ?? "Dados de organização inválidos.",
        },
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
      { error: "Não foi possível atualizar a pasta e as etiquetas do envelope." },
      { headers: noStore, status: 500 },
    );
  }
}
