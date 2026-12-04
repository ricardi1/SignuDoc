import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb, queryOne } from "@/lib/db/connection";
import { resolveEnvelopeViewerAccess } from "@/lib/envelope-access";
import { deadlineFromDays } from "@/lib/envelope-deadline";
import { logRouteError } from "@/lib/security/logging";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import { recordAuditEvent } from "@/lib/services/audit";
import { issueSigningLink } from "@/lib/services/signing-links";
import { DEFAULT_ENVELOPE_DEADLINE_DAYS } from "@/lib/types/domain";
import { resolveAppUrl } from "@/lib/utils/env";
import { resolveActiveWorkspaceFromRequest } from "@/lib/workspace-context";
import { getUserWorkspacePermissions } from "@/lib/workspace-rbac";

type SignerLinkRouteContext = {
  params: Promise<{
    id: string;
    signerId: string;
  }>;
};

const NO_STORE = { "cache-control": "private, no-store" };

/**
 * Emite um link /sign/[token] válido para um signatário pendente,
 * estritamente isolado ao workspace_id ativo na sessão.
 */
export async function POST(
  request: Request,
  context: SignerLinkRouteContext,
) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const session = sessionResult;
  const { id: envelopeId, signerId } = await context.params;
  const database = getDb();

  try {
    const { activeWorkspace } = await resolveActiveWorkspaceFromRequest(
      session.user.id,
      request,
      database,
    );

    const permissions = await getUserWorkspacePermissions(
      session.user.id,
      activeWorkspace.id,
      database,
    );
    if (
      !permissions.has("envelopes.remind") &&
      !permissions.has("envelopes.create")
    ) {
      return NextResponse.json(
        {
          error:
            "Você não tem permissão para emitir links de assinatura neste departamento.",
        },
        { headers: NO_STORE, status: 403 },
      );
    }

    const envelope = await queryOne<{
      expiresAt: number | null;
      id: string;
      status: string;
    }>(
      database,
      `
        SELECT id, status, expires_at AS "expiresAt"
        FROM envelopes
        WHERE id = $1
          AND workspace_id = $2
        LIMIT 1
      `,
      [envelopeId, activeWorkspace.id],
    );

    if (!envelope) {
      return NextResponse.json(
        { error: "Envelope não encontrado neste workspace." },
        { headers: NO_STORE, status: 404 },
      );
    }

    const access = await resolveEnvelopeViewerAccess(
      session.user.id,
      envelopeId,
      database,
    );
    if (!access) {
      return NextResponse.json(
        { error: "Sem permissão para acessar este envelope." },
        { headers: NO_STORE, status: 403 },
      );
    }

    if (envelope.status !== "sent") {
      return NextResponse.json(
        { error: "O link só pode ser copiado para envelopes em andamento." },
        { headers: NO_STORE, status: 409 },
      );
    }

    const signer = await queryOne<{
      email: string;
      id: string;
      name: string;
      role: string;
      signedAt: number | null;
      status: string;
    }>(
      database,
      `
        SELECT id, name, email, role, status, signed_at AS "signedAt"
        FROM signers
        WHERE id = $1
          AND envelope_id = $2
        LIMIT 1
      `,
      [signerId, envelopeId],
    );

    if (!signer) {
      return NextResponse.json(
        { error: "Signatário não encontrado." },
        { headers: NO_STORE, status: 404 },
      );
    }

    if (!["signer", "approver", "witness"].includes(signer.role)) {
      return NextResponse.json(
        {
          error:
            "Somente signatários, aprovadores ou testemunhas possuem link de assinatura.",
        },
        { headers: NO_STORE, status: 409 },
      );
    }

    if (signer.signedAt !== null) {
      return NextResponse.json(
        { error: "Este signatário já concluiu a assinatura." },
        { headers: NO_STORE, status: 409 },
      );
    }

    if (signer.status !== "notified") {
      return NextResponse.json(
        {
          error:
            "O link de assinatura só pode ser gerado para signatários já notificados na etapa atual.",
        },
        { headers: NO_STORE, status: 409 },
      );
    }

    const nowUnix = Math.floor(Date.now() / 1000);
    const expiresAt =
      envelope.expiresAt ??
      deadlineFromDays(nowUnix, DEFAULT_ENVELOPE_DEADLINE_DAYS);
    const appUrl =
      resolveAppUrl() ?? new URL(request.url).origin;

    const issued = await issueSigningLink({
      expiresInSeconds: Math.max(60, expiresAt - nowUnix),
      issuedAt: nowUnix,
    });
    const signingUrl = `${appUrl.replace(/\/+$/, "")}/sign/${encodeURIComponent(issued.token)}`;

    await database.query(
      `
        UPDATE signers
        SET signing_token_hash = $1,
            signing_token_expires_at = $2
        WHERE id = $3
          AND envelope_id = $4
      `,
      [issued.tokenHash, issued.exp, signerId, envelopeId],
    );

    await recordAuditEvent(
      {
        actorEmail: session.user.email,
        actorType: "sender",
        envelopeId,
        event: "reminded_manual",
        ipAddress: getClientIpAddress(request.headers),
        metadata: {
          action: "signer.link_generated",
          actorEmail: session.user.email,
          actorUserId: session.user.id,
          signerEmail: signer.email,
          signerId: signer.id,
          signerName: signer.name,
        },
        userAgent: request.headers.get("user-agent"),
      },
      database,
    );

    return NextResponse.json(
      {
        expiresAt: issued.exp,
        signerName: signer.name,
        signingUrl,
      },
      { headers: NO_STORE, status: 200 },
    );
  } catch (error) {
    logRouteError(error, {
      category: "envelope_signer_link_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Unexpected failure while generating a signer link.",
      path: getRequestPathname(request),
      userId: session.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível gerar o link de assinatura agora." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
