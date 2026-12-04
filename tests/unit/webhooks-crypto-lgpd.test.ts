import assert from "node:assert/strict";
import test from "node:test";

import { maskPhoneForLog } from "../../src/lib/phone.ts";
import {
  openWebhookSecret,
  sealWebhookSecret,
} from "../../src/lib/webhooks/endpoints.ts";

const TEST_ENV = {
  BETTER_AUTH_SECRET: "unit-test-secret-key-at-least-32-chars-long-012345",
};

test("sealWebhookSecret and openWebhookSecret round-trip exact whsec_ secret", () => {
  const original = "whsec_a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718";
  const sealed = sealWebhookSecret(original, TEST_ENV);

  assert.notEqual(sealed, original);
  assert.ok(!sealed.includes("whsec_"));
  assert.equal(openWebhookSecret(sealed, TEST_ENV), original);
});

test("openWebhookSecret maintains backward compatibility with legacy plaintext whsec_ secrets", () => {
  const legacyPlaintext = "whsec_unirios_legacy_plaintext_secret_9876543210";

  assert.equal(openWebhookSecret(legacyPlaintext, TEST_ENV), legacyPlaintext);
});

test("maskPhoneForLog never exposes full phone number in logs", () => {
  const rawPhone = "5575999887766";
  const masked = maskPhoneForLog(rawPhone);

  assert.equal(masked, "5575*****7766");
  assert.ok(!masked.includes(rawPhone));
  assert.ok(!masked.includes("99988"));
  assert.equal(maskPhoneForLog("12345"), "***");
});
