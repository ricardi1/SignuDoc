import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb, queryOne } from "@/lib/db/connection";
import { deadlineFromDays } from "@/lib/envelope-deadline";
import { logRouteError } from "@/lib/security/logging";
import { getRequestPathname } from "@/lib/security/request";
import { issueSigningLink } from "@/lib/services/signing-links";
import {
  buildVerificationCookieValue,
  verificationCookieName,
} from "@/lib/signer-checks";
import { DEFAULT_ENVELOPE_DEADLINE_DAYS } from "@/lib/types/domain";
import { resolveAppUrl } from "@/lib/utils/env";
import { getUserWorkspacePermissions } from "@/lib/workspace-rbac";

type InPersonStartContext = {
  params: Promise<{
    id: string;
    signerId: string;
  }>;
};

const NO_STORE = { "cache-control": "private, no-store" };

export async function POST(request: Request, context: InPersonStartContext) {
  const sessionResult = await requireVerifiedSenderSession(request);
  if (sessionResult instanceof Response) return sessionResult;

  const session = sessionResult;
  const { id: envelopeId, signerId } = await context.params;
  const database = getDb();

  try {
    const envelope = await queryOne<{
      expiresAt: number | null;
      id: string;
      status: string;
      userId: string;
      workspaceId: string | null;
    }>(
      database,
      `
        SELECT
          id,
          user_id AS "userId",
          workspace_id AS "workspaceId",
          status,
          expires_at AS "expiresAt"
        FROM envelopes
        WHERE id = $1
      `,
      [envelopeId],
    );

    if (!envelope) {
      return NextResponse.json(
        { error: "Envelope não encontrado." },
        { headers: NO_STORE, status: 404 },
      );
    }

    if (envelope.workspaceId) {
      const permissions = await getUserWorkspacePermissions(
        session.user.id,
        envelope.workspaceId,
        database,
      );
      const isOwner = envelope.userId === session.user.id;
      const canSeeEnvelope = isOwner || permissions.has("envelopes.view_all");
      const canInPerson =
        permissions.has("envelopes.remind") ||
        permissions.has("envelopes.create");

      if (!canSeeEnvelope) {
        return NextResponse.json(
          { error: "Envelope não encontrado." },
          { headers: NO_STORE, status: 404 },
        );
      }

      if (!canInPerson) {
        return NextResponse.json(
          {
            error:
              "Você não tem permissão para iniciar assinatura presencial neste workspace.",
          },
          { headers: NO_STORE, status: 403 },
        );
      }
    } else if (envelope.userId !== session.user.id) {
      return NextResponse.json(
        { error: "Envelope não encontrado." },
        { headers: NO_STORE, status: 404 },
      );
    }

    if (envelope.status !== "sent") {
      return NextResponse.json(
        {
          error:
            "A assinatura presencial só pode ser iniciada para envelopes enviados.",
        },
        { headers: NO_STORE, status: 409 },
      );
    }

    const signer = await queryOne<{ id: string; status: string }>(
      database,
      `
        SELECT id, status
        FROM signers
        WHERE id = $1
          AND envelope_id = $2
          AND role IN ('signer', 'approver', 'witness')
      `,
      [signerId, envelopeId],
    );

    if (!signer) {
      return NextResponse.json(
        { error: "Signatário não encontrado." },
        { headers: NO_STORE, status: 404 },
      );
    }

    if (signer.status === "signed" || signer.status === "declined") {
      return NextResponse.json(
        { error: "Este signatário já concluiu ou recusou este documento." },
        { headers: NO_STORE, status: 409 },
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const expiresAt =
      typeof envelope.expiresAt === "number" && envelope.expiresAt > now
        ? envelope.expiresAt
        : deadlineFromDays(now, DEFAULT_ENVELOPE_DEADLINE_DAYS);
    const issuedLink = await issueSigningLink({
      expiresInSeconds: Math.max(60, expiresAt - now),
      issuedAt: now,
    });

    await database.query(
      `
        UPDATE signers
        SET
          status = 'notified',
          signing_token_hash = $1,
          signing_token_expires_at = $2,
          turn_started_at = COALESCE(turn_started_at, $3),
          signed_in_person = true,
          in_person_host_id = $4,
          updated_at = $3
        WHERE id = $5 AND envelope_id = $6
      `,
      [
        issuedLink.tokenHash,
        issuedLink.exp,
        now,
        session.user.id,
        signerId,
        envelopeId,
      ],
    );

    // Operator validated the signer in person: waive OTP/access-code gates for this session cookie.
    const cookie = buildVerificationCookieValue(issuedLink.tokenHash, [
      "access_code",
      "email_code",
      "whatsapp_otp",
    ]);
    const response = NextResponse.json(
      {
        redirectUrl: `/in-person/${encodeURIComponent(issuedLink.token)}`,
      },
      { headers: NO_STORE, status: 200 },
    );

    response.cookies.set(
      verificationCookieName(issuedLink.tokenHash),
      cookie.value,
      {
        httpOnly: true,
        maxAge: cookie.maxAge,
        path: "/",
        sameSite: "lax",
        secure: resolveAppUrl()?.startsWith("https://") ?? false,
      },
    );

    return response;
  } catch (error) {
    logRouteError(error, {
      category: "signing",
      message: "Failed to start in-person signing session.",
      metadata: { envelopeId, signerId },
      path: getRequestPathname(request),
      userId: session.user.id,
    });

    return NextResponse.json(
      { error: "Não foi possível iniciar a assinatura presencial agora." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
