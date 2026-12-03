import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import { resolveActiveWorkspaceFromRequest } from "@/lib/workspace-context";
import { resendWorkspaceInvitation } from "@/lib/workspace-invitations";
import { WorkspaceError } from "@/lib/workspaces";

const NO_STORE = { "cache-control": "private, no-store" };

type InvitationResendContext = {
  params: Promise<{ id: string }>;
};

export async function POST(
  request: Request,
  context: InvitationResendContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const { id } = await context.params;

  try {
    const database = getDb();
    const { activeWorkspace } = await resolveActiveWorkspaceFromRequest(
      sessionResult.user.id,
      request,
      database,
    );
    const result = await resendWorkspaceInvitation(
      sessionResult.user.id,
      activeWorkspace.id,
      id,
      database,
    );

    return NextResponse.json(result, { headers: NO_STORE, status: 200 });
  } catch (error) {
    if (error instanceof WorkspaceError) {
      return NextResponse.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    return NextResponse.json(
      { error: "Não foi possível reenviar o convite." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
