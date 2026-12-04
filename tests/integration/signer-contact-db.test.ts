import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import type pg from "pg";

import { PATCH as patchSignerContact } from "../../src/app/api/envelopes/[id]/signers/[signerId]/route.ts";
import { replaceAuthSessionResolverForTests } from "../../src/lib/auth/server.ts";
import { replaceDbPoolForTests } from "../../src/lib/db/connection.ts";
import { openTestDatabase } from "../../src/lib/db/test-database.ts";

let database: pg.Pool | null = null;
let previousPool: pg.Pool | null = null;
let dbUnavailableReason: string | null = null;

const createdUserIds: string[] = [];
const createdWorkspaceIds: string[] = [];
const createdEnvelopeIds: string[] = [];

before(async () => {
  try {
    database = await openTestDatabase();
    previousPool = replaceDbPoolForTests(database);
  } catch (error) {
    dbUnavailableReason =
      error instanceof Error ? error.message : "PostgreSQL de teste indisponível";
  }
});

after(async () => {
  replaceAuthSessionResolverForTests(null);

  if (database) {
    for (const envelopeId of createdEnvelopeIds) {
      await database.query(`DELETE FROM envelopes WHERE id = $1`, [envelopeId]).catch(() => {});
    }
    for (const workspaceId of createdWorkspaceIds) {
      await database
        .query(`DELETE FROM public.workspaces WHERE id = $1`, [workspaceId])
        .catch(() => {});
    }
    for (const userId of createdUserIds) {
      await database.query(`DELETE FROM public."user" WHERE id = $1`, [userId]).catch(() => {});
    }
    if (previousPool) {
      replaceDbPoolForTests(previousPool);
    }
    await database.end().catch(() => {});
  }
});

test("PATCH /api/envelopes/[id]/signers/[signerId] updates pending signer email/WhatsApp + logs audit, and rejects signed signer with 409", async (t) => {
  if (!database) {
    t.skip(`PostgreSQL de teste não disponível localmente: ${dbUnavailableReason}`);
    return;
  }

  const now = Math.floor(Date.now() / 1000);
  const userId = `usr_int_${randomUUID()}`;
  const workspaceId = `ws_int_${randomUUID()}`;
  const envelopeId = `env_int_${randomUUID()}`;
  const pendingSignerId = `sig_pending_${randomUUID()}`;
  const signedSignerId = `sig_signed_${randomUUID()}`;

  createdUserIds.push(userId);
  createdWorkspaceIds.push(workspaceId);
  createdEnvelopeIds.push(envelopeId);

  await database.query(
    `INSERT INTO public."user" (id, name, email, "emailVerified", role, "createdAt", "updatedAt")
     VALUES ($1, 'Remetente Teste', $2, true, 'user', now(), now())`,
    [userId, `sender_${userId}@example.com`],
  );
  await database.query(
    `INSERT INTO public.workspaces (id, name, slug, active, created_at, updated_at)
     VALUES ($1, 'Empresa Integração', $2, true, now(), now())`,
    [workspaceId, `int-${workspaceId.slice(-8)}`],
  );
  await database.query(
    `INSERT INTO public.workspace_members (workspace_id, user_id, role, created_at)
     VALUES ($1, $2, 'admin', now())`,
    [workspaceId, userId],
  );
  await database.query(
    `INSERT INTO envelopes (
       id, user_id, workspace_id, title, status,
       source_pdf_key, source_pdf_filename, source_pdf_size_bytes, source_pdf_hash,
       page_count, sent_at, created_at, updated_at
     )
     VALUES ($1, $2, $3, 'Contrato Teste Contato', 'sent', 'k.pdf', 'k.pdf', 100, 'abc', 1, $4, $4, $4)`,
    [envelopeId, userId, workspaceId, now],
  );
  await database.query(
    `INSERT INTO signers (
       id, envelope_id, name, email, phone, role, status, sign_order, created_at, updated_at
     )
     VALUES ($1, $2, 'Signatário Pendente', 'old@example.com', '5575999001122', 'signer', 'notified', 1, $3, $3)`,
    [pendingSignerId, envelopeId, now],
  );
  await database.query(
    `INSERT INTO signers (
       id, envelope_id, name, email, phone, role, status, sign_order, signed_at, created_at, updated_at
     )
     VALUES ($1, $2, 'Signatário Assinado', 'signed@example.com', '5575999003344', 'signer', 'signed', 2, $3, $3, $3)`,
    [signedSignerId, envelopeId, now],
  );

  replaceAuthSessionResolverForTests(() => ({
    session: {
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 3_600_000),
      id: "sess-int-1",
      token: "sess-int-token",
      updatedAt: new Date(),
      userId,
    },
    user: {
      createdAt: new Date(),
      email: `sender_${userId}@example.com`,
      emailVerified: true,
      id: userId,
      name: "Remetente Teste",
      role: "user",
      twoFactorEnabled: false,
      updatedAt: new Date(),
    },
  }) as unknown as NonNullable<
    Awaited<ReturnType<typeof import("../../src/lib/auth/server.ts").getAuthSessionFromHeaders>>
  >);

  // 1) Update pending signer email & WhatsApp -> 200 + audit event recorded
  const updateResp = await patchSignerContact(
    new Request(
      `http://localhost:3000/api/envelopes/${envelopeId}/signers/${pendingSignerId}`,
      {
        body: JSON.stringify({
          email: "new.contact@example.com",
          phone: "(75) 98877-6655",
        }),
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        method: "PATCH",
      },
    ),
    { params: Promise.resolve({ id: envelopeId, signerId: pendingSignerId }) },
  );
  assert.equal(updateResp.status, 200);

  const signerRow = await database.query<{ email: string; phone: string | null }>(
    `SELECT email, phone FROM signers WHERE id = $1`,
    [pendingSignerId],
  );
  assert.equal(signerRow.rows[0]?.email, "new.contact@example.com");
  assert.equal(signerRow.rows[0]?.phone, "5575988776655");

  const auditRow = await database.query<{ event: string }>(
    `SELECT event FROM audit_events WHERE envelope_id = $1 AND event = 'signer_corrected'`,
    [envelopeId],
  );
  assert.ok(
    auditRow.rows.length >= 1,
    "Expected signer_corrected event in audit_events",
  );

  // 2) Attempt to edit already-signed signer -> 409 Conflict
  const conflictResp = await patchSignerContact(
    new Request(
      `http://localhost:3000/api/envelopes/${envelopeId}/signers/${signedSignerId}`,
      {
        body: JSON.stringify({
          email: "tamper@example.com",
          phone: "(75) 91111-2222",
        }),
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        method: "PATCH",
      },
    ),
    { params: Promise.resolve({ id: envelopeId, signerId: signedSignerId }) },
  );
  assert.equal(conflictResp.status, 409);
});
