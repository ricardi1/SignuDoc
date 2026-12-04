import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import type { Pool, QueryResult } from "pg";

import { GET as getEnvelopeAudit } from "../../src/app/api/envelopes/[id]/audit/route.ts";
import { GET as getEnvelopeDocument } from "../../src/app/api/envelopes/[id]/document/route.ts";
import { GET as getEnvelopeDownload } from "../../src/app/api/envelopes/[id]/download/route.ts";
import { POST as postSignerLink } from "../../src/app/api/envelopes/[id]/signers/[signerId]/link/route.ts";
import { GET as getWorkspaceWebhooks } from "../../src/app/api/integrations/webhooks/route.ts";
import {
  GET as getInternalWebhooks,
  POST as postInternalWebhooks,
} from "../../src/app/api/internal/webhooks/route.ts";
import { GET as getUserAvatar } from "../../src/app/api/users/[id]/avatar/route.ts";
import { GET as getV1Me } from "../../src/app/api/v1/me/route.ts";
import { hashApiKey } from "../../src/lib/api-keys.ts";
import { replaceAuthSessionResolverForTests } from "../../src/lib/auth/server.ts";
import { replaceDbPoolForTests } from "../../src/lib/db/connection.ts";
import { sealWebhookSecret } from "../../src/lib/webhooks/endpoints.ts";

let previousPool: Pool | null = null;

function installFakePool(
  handler: (sql: string, params?: unknown[]) => { rows: unknown[]; rowCount?: number },
) {
  const fakePool = {
    async query(sql: string, params?: unknown[]): Promise<QueryResult> {
      const normalized = sql.replace(/\s+/g, " ").trim();
      const res = handler(normalized, params);
      return {
        command: "SELECT",
        fields: [],
        oid: 0,
        rowCount: res.rowCount ?? res.rows.length,
        rows: res.rows,
      } as QueryResult;
    },
  } as unknown as Pool;

  previousPool = replaceDbPoolForTests(fakePool);
}

function makeFakeSession(user: {
  email: string;
  id: string;
  name?: string;
  role?: string;
}) {
  return {
    session: {
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 3_600_000),
      id: "sess-test-1",
      token: "sess-token-test",
      updatedAt: new Date(),
      userId: user.id,
    },
    user: {
      createdAt: new Date(),
      email: user.email,
      emailVerified: true,
      id: user.id,
      name: user.name ?? "Test User",
      role: user.role ?? "user",
      twoFactorEnabled: false,
      updatedAt: new Date(),
    },
  } as unknown as NonNullable<
    Awaited<ReturnType<typeof import("../../src/lib/auth/server.ts").getAuthSessionFromHeaders>>
  >;
}

afterEach(() => {
  replaceAuthSessionResolverForTests(null);
  if (previousPool) {
    replaceDbPoolForTests(previousPool);
    previousPool = null;
  }
});

test("AUD-02 & AUD-06: Auditor (read-only) receives 403 on signer link, download, document, and audit", async () => {
  const auditor = { email: "auditor@example.com", id: "user-auditor" };
  const owner = { email: "owner@example.com", id: "user-owner" };
  replaceAuthSessionResolverForTests(() => makeFakeSession(auditor));

  installFakePool((sql) => {
    if (sql.includes("FROM app_settings") || sql.includes("from app_settings")) {
      return { rows: [] };
    }
    if (sql.includes('select role from public."user"') || sql.includes('SELECT role FROM public."user"')) {
      return { rows: [{ role: "user" }] };
    }
    if (sql.includes("FROM envelopes WHERE id = $1 LIMIT 1")) {
      return { rows: [{ workspaceId: "ws-1" }] };
    }
    if (sql.includes("FROM public.workspaces")) {
      return {
        rows: [
          {
            active: true,
            description: null,
            id: "ws-1",
            name: "Unirios",
            role: "member",
            slug: "unirios",
          },
        ],
      };
    }
    if (sql.includes("FROM public.workspace_members wm")) {
      // Read-only Auditor: only envelopes.view (NO envelopes.remind, NO envelopes.create, NO envelopes.download)
      return {
        rows: [
          {
            legacyRole: "member",
            permissions: ["envelopes.view"],
            roleId: "wrole_ws-1_auditor",
          },
        ],
      };
    }
    if (sql.includes("FROM public.workspace_members") && sql.includes("workspace_id = $1")) {
      return { rows: [{ allowed: 1, role: "member" }] };
    }
    if (sql.includes('owner.email AS "ownerEmail"')) {
      return {
        rows: [
          {
            ownerEmail: owner.email,
            ownerName: "Owner",
            ownerUserId: owner.id,
            sharesTeam: true,
            status: "completed",
            viewerRole: "user",
            workspaceId: "ws-1",
          },
        ],
      };
    }
    return { rows: [] };
  });

  const ctxLink = { params: Promise.resolve({ id: "env-1", signerId: "sig-1" }) };
  const linkResp = await postSignerLink(
    new Request("http://localhost:3000/api/envelopes/env-1/signers/sig-1/link", {
      headers: { origin: "http://localhost:3000" },
      method: "POST",
    }),
    ctxLink,
  );
  assert.equal(linkResp.status, 403);

  const ctxEnv = { params: Promise.resolve({ id: "env-1" }) };
  const dlResp = await getEnvelopeDownload(
    new Request("http://localhost:3000/api/envelopes/env-1/download?type=signed"),
    ctxEnv,
  );
  assert.equal(dlResp.status, 403);

  const docResp = await getEnvelopeDocument(
    new Request("http://localhost:3000/api/envelopes/env-1/document"),
    ctxEnv,
  );
  assert.equal(docResp.status, 403);

  const auditResp = await getEnvelopeAudit(
    new Request("http://localhost:3000/api/envelopes/env-1/audit"),
    ctxEnv,
  );
  assert.equal(auditResp.status, 403);
});

test("AUD-02: Signer link endpoint rejects cc recipients and signers whose turn has not arrived (status !== 'notified')", async () => {
  const operator = { email: "op@example.com", id: "user-op" };
  replaceAuthSessionResolverForTests(() => makeFakeSession(operator));

  let currentSignerRow = {
    email: "cc@example.com",
    id: "sig-cc",
    name: "Copy Person",
    role: "cc",
    signedAt: null as number | null,
    status: "notified",
  };

  installFakePool((sql) => {
    if (sql.includes("FROM app_settings") || sql.includes("from app_settings")) {
      return { rows: [] };
    }
    if (sql.includes('select role from public."user"')) {
      return { rows: [{ role: "user" }] };
    }
    if (sql.includes("FROM envelopes WHERE id = $1 LIMIT 1")) {
      return { rows: [{ workspaceId: "ws-1" }] };
    }
    if (sql.includes("FROM public.workspace_members wm") || sql.includes("FROM workspace_members wm")) {
      return {
        rows: [
          {
            legacyRole: "member",
            permissions: ["envelopes.view", "envelopes.create", "envelopes.remind"],
            roleId: "wrole_ws-1_operator",
          },
        ],
      };
    }
    if (sql.includes("FROM workspace_members") || sql.includes("FROM public.workspace_members")) {
      return { rows: [{ allowed: 1, role: "member", workspaceId: "ws-1" }] };
    }
    if (sql.includes("FROM workspaces") || sql.includes("FROM public.workspaces")) {
      return {
        rows: [
          {
            active: true,
            description: null,
            id: "ws-1",
            name: "Unirios",
            role: "member",
            slug: "unirios",
          },
        ],
      };
    }
    if (sql.includes('SELECT id, status, expires_at AS "expiresAt" FROM envelopes')) {
      return { rows: [{ expiresAt: null, id: "env-1", status: "sent" }] };
    }
    if (sql.includes('owner.email AS "ownerEmail"')) {
      return {
        rows: [
          {
            ownerEmail: operator.email,
            ownerName: "Operator",
            ownerUserId: operator.id,
            sharesTeam: true,
            status: "sent",
            viewerRole: "user",
            workspaceId: "ws-1",
          },
        ],
      };
    }
    if (sql.includes('FROM signers WHERE id = $1')) {
      return { rows: [currentSignerRow] };
    }
    return { rows: [] };
  });

  // Case 1: role === "cc" -> 409
  const ccResp = await postSignerLink(
    new Request("http://localhost:3000/api/envelopes/env-1/signers/sig-cc/link", {
      headers: { origin: "http://localhost:3000" },
      method: "POST",
    }),
    { params: Promise.resolve({ id: "env-1", signerId: "sig-cc" }) },
  );
  assert.equal(ccResp.status, 409);

  // Case 2: role === "signer", status === "pending" (not notified yet) -> 409
  currentSignerRow = {
    email: "next@example.com",
    id: "sig-next",
    name: "Next Signer",
    role: "signer",
    signedAt: null,
    status: "pending",
  };
  const pendingResp = await postSignerLink(
    new Request("http://localhost:3000/api/envelopes/env-1/signers/sig-next/link", {
      headers: { origin: "http://localhost:3000" },
      method: "POST",
    }),
    { params: Promise.resolve({ id: "env-1", signerId: "sig-next" }) },
  );
  assert.equal(pendingResp.status, 409);
});

test("AUD-04: GET /api/integrations/webhooks returns only masked secret (never full whsec_)", async () => {
  const prevSecret = process.env.BETTER_AUTH_SECRET;
  process.env.BETTER_AUTH_SECRET = "integration-test-secret-0123456789abcdef";

  try {
    const admin = { email: "admin@example.com", id: "user-admin", role: "admin" };
    replaceAuthSessionResolverForTests(() => makeFakeSession(admin));

    const fullSecret = "whsec_0123456789abcdef0123456789abcdef0123456789abcdef";
    const sealed = sealWebhookSecret(fullSecret);

    installFakePool((sql) => {
      if (sql.includes("FROM app_settings") || sql.includes("from app_settings")) {
        return { rows: [] };
      }
      if (sql.includes('select role from public."user"')) {
        return { rows: [{ role: "admin" }] };
      }
      if (sql.includes("FROM workspaces") || sql.includes("FROM public.workspaces")) {
        return {
          rows: [
            {
              active: true,
              description: null,
              id: "ws-1",
              name: "Unirios",
              role: "admin",
              slug: "unirios",
            },
          ],
        };
      }
      if (sql.includes("FROM workspace_members") || sql.includes("FROM public.workspace_members")) {
        return { rows: [{ allowed: 1, role: "admin", workspaceId: "ws-1" }] };
      }
      if (sql.includes("FROM webhooks WHERE workspace_id = $1")) {
        return {
          rows: [
            {
              createdAt: 1_800_000_000,
              events: ["envelope.completed"],
              id: "wh_1",
              isActive: true,
              name: "Bridge Unirios",
              secret: sealed,
              url: "https://bridge.example.com/webhooks/signudoc/unirios",
              workspaceId: "ws-1",
            },
          ],
        };
      }
      return { rows: [] };
    });

    const resp = await getWorkspaceWebhooks(
      new Request("http://localhost:3000/api/integrations/webhooks"),
    );
    assert.equal(resp.status, 200);
    const body = (await resp.json()) as {
      webhooks: Array<{ secret: string }>;
    };
    assert.equal(body.webhooks.length, 1);
    assert.equal(body.webhooks[0]?.secret, "whsec_****cdef");
    assert.notEqual(body.webhooks[0]?.secret, fullSecret);
  } finally {
    if (prevSecret === undefined) {
      delete process.env.BETTER_AUTH_SECRET;
    } else {
      process.env.BETTER_AUTH_SECRET = prevSecret;
    }
  }
});

test("AUD-07: GET /api/users/[id]/avatar returns 401 when unauthenticated", async () => {
  replaceAuthSessionResolverForTests(() => null);

  const resp = await getUserAvatar(
    new Request("http://localhost:3000/api/users/user-1/avatar"),
    { params: Promise.resolve({ id: "user-1" }) },
  );
  assert.equal(resp.status, 401);
});

test("AUD-10: Malicious Origin on mutating session route returns 403, while /api/v1/me with Bearer API Key succeeds", async () => {
  const user = { email: "sender@example.com", id: "user-sender" };
  replaceAuthSessionResolverForTests(() => makeFakeSession(user));

  // Cross-origin POST to session-authenticated route must be blocked with 403
  const csrfResp = await postSignerLink(
    new Request("http://localhost:3000/api/envelopes/env-1/signers/sig-1/link", {
      headers: { origin: "https://evil.attacker.example" },
      method: "POST",
    }),
    { params: Promise.resolve({ id: "env-1", signerId: "sig-1" }) },
  );
  assert.equal(csrfResp.status, 403);

  // /api/v1/me with Bearer API Key (even with foreign Origin) must remain 200
  const rawApiKey = "sdk_live_integration_test_token_0123456789abcdef";
  const keyHash = hashApiKey(rawApiKey);

  installFakePool((sql) => {
    if (sql.includes("FROM api_keys")) {
      return {
        rows: [
          {
            active: true,
            email: "bridge@unirios.edu.br",
            emailVerified: true,
            expiresAt: null,
            id: "key-1",
            keyHash,
            name: "RM Bridge",
            revokedAt: null,
            role: "user",
            scopes: ["envelopes:read", "envelopes:write"],
            userId: "user-bridge",
            userName: "RM Bridge",
            workspaceId: "ws-unirios",
          },
        ],
      };
    }
    if (sql.includes("UPDATE api_keys")) {
      return { rows: [], rowCount: 1 };
    }
    return { rows: [] };
  });

  const v1Resp = await getV1Me(
    new Request("http://localhost:3000/api/v1/me", {
      headers: {
        authorization: `Bearer ${rawApiKey}`,
        origin: "https://external-client.example",
      },
    }),
  );
  assert.equal(v1Resp.status, 200);
});

test("AUD-12: /api/internal/webhooks in production rejects missing CRON_SECRET (503) and invalid Bearer (401)", async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevCronSecret = process.env.CRON_SECRET;

  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.CRON_SECRET;

    const missingGet = await getInternalWebhooks(
      new Request("http://localhost:3000/api/internal/webhooks", { method: "GET" }),
    );
    assert.equal(missingGet.status, 503);

    const missingPost = await postInternalWebhooks(
      new Request("http://localhost:3000/api/internal/webhooks", { method: "POST" }),
    );
    assert.equal(missingPost.status, 503);

    process.env.CRON_SECRET = "super-secret-cron-token-123456";

    const invalidGet = await getInternalWebhooks(
      new Request("http://localhost:3000/api/internal/webhooks", {
        headers: { authorization: "Bearer wrong-token" },
        method: "GET",
      }),
    );
    assert.equal(invalidGet.status, 401);

    const noAuthPost = await postInternalWebhooks(
      new Request("http://localhost:3000/api/internal/webhooks", {
        method: "POST",
      }),
    );
    assert.equal(noAuthPost.status, 401);
  } finally {
    if (prevNodeEnv === undefined) {
      delete (process.env as Record<string, string | undefined>).NODE_ENV;
    } else {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    }
    if (prevCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = prevCronSecret;
    }
  }
});
