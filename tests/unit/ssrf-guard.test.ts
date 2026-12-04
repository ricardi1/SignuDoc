import assert from "node:assert/strict";
import test from "node:test";

import { isPrivateAddress } from "../../src/lib/services/private-address.ts";
import {
  parseWebhookUrl,
  WebhookUrlError,
} from "../../src/lib/webhooks/safe-post.ts";

test("isPrivateAddress blocks loopback, RFC1918, link-local/metadata, and private IPv6 ranges", () => {
  const blocked = [
    "127.0.0.1",
    "::1",
    "10.0.0.1",
    "172.16.0.1",
    "172.31.255.254",
    "192.168.1.10",
    "169.254.169.254",
    "fc00::1",
    "fe80::1",
    "localhost",
  ];

  for (const host of blocked) {
    assert.equal(
      isPrivateAddress(host),
      true,
      `Expected ${host} to be classified as private/blocked`,
    );
  }
});

test("isPrivateAddress and parseWebhookUrl allow Cloudflare public IPs in 172.64.0.0/13", () => {
  const cloudflarePublicIps = ["172.64.0.1", "172.70.10.5", "172.71.255.254"];

  for (const ip of cloudflarePublicIps) {
    assert.equal(
      isPrivateAddress(ip),
      false,
      `Cloudflare public IP ${ip} must NOT be blocked as RFC1918 172.16.0.0/12`,
    );

    const parsed = parseWebhookUrl(`https://${ip}/webhooks/signudoc/unirios`, {
      NODE_ENV: "production",
    });
    assert.equal(parsed.hostname, ip);
  }
});

test("parseWebhookUrl rejects non-HTTPS in production and dangerous schemes/hosts", () => {
  const prodEnv = { NODE_ENV: "production" };
  const rejectedUrls = [
    "http://hooks.example.com/signudoc",
    "file:///etc/passwd",
    "https://127.0.0.1/hook",
    "https://[::1]/hook",
    "https://10.0.0.1/hook",
    "https://172.16.0.1/hook",
    "https://172.31.255.254/hook",
    "https://192.168.1.10/hook",
    "https://169.254.169.254/latest/meta-data",
    "https://[fc00::1]/hook",
    "https://[fe80::1]/hook",
  ];

  for (const badUrl of rejectedUrls) {
    assert.throws(
      () => parseWebhookUrl(badUrl, prodEnv),
      WebhookUrlError,
      `Expected ${badUrl} to be rejected in production`,
    );
  }

  // Plain HTTP is allowed only in development
  assert.equal(
    parseWebhookUrl("http://hooks.example.com/signudoc", {
      NODE_ENV: "development",
    }).toString(),
    "http://hooks.example.com/signudoc",
  );
});

test("parseWebhookUrl respects WEBHOOK_ALLOWLIST_HOSTS when configured", () => {
  const envWithAllowlist = {
    NODE_ENV: "production",
    WEBHOOK_ALLOWLIST_HOSTS: "10.0.0.1, bridge.internal.local",
  };

  assert.equal(
    parseWebhookUrl("https://10.0.0.1/webhooks/signudoc", envWithAllowlist).toString(),
    "https://10.0.0.1/webhooks/signudoc",
  );
  assert.throws(
    () => parseWebhookUrl("https://10.0.0.2/webhooks/signudoc", envWithAllowlist),
    WebhookUrlError,
  );
});
