import assert from "node:assert/strict";
import test from "node:test";

import {
  clearMicrosoftGraphTokenCache,
  EmailRateLimitError,
  formatMicrosoftGraphErrorForUser,
  MicrosoftGraphEmailError,
  MS_GRAPH_MAX_ATTACHMENT_BYTES,
  sendViaMicrosoftGraph,
} from "./microsoft-graph-email.ts";

const baseEnv = {
  MS_GRAPH_CLIENT_ID: "client-id-123",
  MS_GRAPH_CLIENT_SECRET: "super-secret-value",
  MS_GRAPH_DEFAULT_SENDER: "assinatura@unirios.edu.br",
  MS_GRAPH_TENANT_ID: "tenant-id-456",
};

const baseConfig = {
  organizationName: "UniRios",
  senderAddress: "UniRios <assinatura@unirios.edu.br>",
  supportAddress: "rh@unirios.edu.br",
};

test("Microsoft Graph caches OAuth token, sends HTML with saveToSentItems:false, replyTo and Base64 attachment", async () => {
  clearMicrosoftGraphTokenCache();

  let tokenCalls = 0;
  const sendCalls: Array<{ body: Record<string, unknown>; url: string }> = [];

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("/oauth2/v2.0/token")) {
      tokenCalls += 1;
      return new Response(
        JSON.stringify({ access_token: "token-abc", expires_in: 3600 }),
        { headers: { "content-type": "application/json" }, status: 200 },
      );
    }

    sendCalls.push({
      body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
      url,
    });
    return new Response(null, {
      headers: { "request-id": "graph-req-1" },
      status: 202,
    });
  }) as typeof fetch;

  const first = await sendViaMicrosoftGraph({
    config: baseConfig,
    env: baseEnv,
    fetchImpl: mockFetch,
    message: {
      attachments: [
        {
          content: new Uint8Array([1, 2, 3, 4]),
          contentType: "application/pdf",
          filename: "contrato.pdf",
        },
      ],
      htmlBody: "<p>Olá</p>",
      subject: "Assinatura",
      template: "signing_invitation",
      textBody: "Olá",
      to: "aluno@example.com",
    },
  });

  await sendViaMicrosoftGraph({
    config: baseConfig,
    env: baseEnv,
    fetchImpl: mockFetch,
    message: {
      htmlBody: "<p>Segundo</p>",
      subject: "Segundo",
      template: "test_email",
      textBody: "Segundo",
      to: "aluno@example.com",
    },
  });

  assert.equal(tokenCalls, 1, "token should be reused from in-memory cache");
  assert.equal(sendCalls.length, 2);
  assert.equal(first.messageId, "graph-req-1");
  assert.ok(
    sendCalls[0].url.endsWith(
      "/v1.0/users/assinatura%40unirios.edu.br/sendMail",
    ),
  );
  assert.equal(sendCalls[0].body.saveToSentItems, false);

  const msg = sendCalls[0].body.message as Record<string, unknown>;
  assert.deepEqual(msg.body, { content: "<p>Olá</p>", contentType: "HTML" });
  assert.deepEqual(msg.replyTo, [
    { emailAddress: { address: "rh@unirios.edu.br" } },
  ]);
  assert.deepEqual(msg.attachments, [
    {
      "@odata.type": "#microsoft.graph.fileAttachment",
      contentBytes: Buffer.from([1, 2, 3, 4]).toString("base64"),
      contentType: "application/pdf",
      name: "contrato.pdf",
    },
  ]);
});

test("Microsoft Graph omits attachments larger than 2.8 MB without failing delivery", async () => {
  clearMicrosoftGraphTokenCache();

  let capturedBody: Record<string, unknown> | null = null;
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("/oauth2/v2.0/token")) {
      return new Response(
        JSON.stringify({ access_token: "token-big", expires_in: 3600 }),
        { headers: { "content-type": "application/json" }, status: 200 },
      );
    }
    capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<
      string,
      unknown
    >;
    return new Response(null, { status: 202 });
  }) as typeof fetch;

  await sendViaMicrosoftGraph({
    config: baseConfig,
    env: baseEnv,
    fetchImpl: mockFetch,
    message: {
      attachments: [
        {
          content: new Uint8Array(MS_GRAPH_MAX_ATTACHMENT_BYTES + 1024),
          contentType: "application/pdf",
          filename: "grande.pdf",
        },
      ],
      htmlBody: "<p>Link de download</p>",
      subject: "Documento grande",
      template: "completion_notification",
      textBody: "Link de download",
      to: "aluno@example.com",
    },
  });

  const msg = (capturedBody as { message?: Record<string, unknown> } | null)
    ?.message;
  assert.ok(msg);
  assert.equal(msg.attachments, undefined);
});

test("Microsoft Graph throws EmailRateLimitError on HTTP 429 with Retry-After", async () => {
  clearMicrosoftGraphTokenCache();

  const mockFetch = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("/oauth2/v2.0/token")) {
      return new Response(
        JSON.stringify({ access_token: "token-429", expires_in: 3600 }),
        { headers: { "content-type": "application/json" }, status: 200 },
      );
    }
    return new Response(JSON.stringify({ error: { code: "TooManyRequests" } }), {
      headers: { "retry-after": "45" },
      status: 429,
    });
  }) as typeof fetch;

  await assert.rejects(
    () =>
      sendViaMicrosoftGraph({
        config: baseConfig,
        env: baseEnv,
        fetchImpl: mockFetch,
        message: {
          subject: "Teste 429",
          template: "test_email",
          textBody: "Teste",
          to: "aluno@example.com",
        },
      }),
    (err: unknown) => {
      assert.ok(err instanceof EmailRateLimitError);
      assert.equal(err.retryAfterSeconds, 45);
      return true;
    },
  );
});

test("formatMicrosoftGraphErrorForUser explains RBAC shared mailbox permissions on 403", () => {
  const err = new MicrosoftGraphEmailError({
    graphErrorCode: "ErrorAccessDenied",
    message: "Access is denied.",
    statusCode: 403,
  });

  const message = formatMicrosoftGraphErrorForUser(
    err,
    "assinatura@colegiosete.com.br",
  );
  assert.match(message, /RBAC/i);
  assert.match(message, /Exchange Online/i);
  assert.match(message, /assinatura@colegiosete\.com\.br/);
});
