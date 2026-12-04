import assert from "node:assert/strict";
import test from "node:test";

import { extractSignatureInitials } from "../../src/lib/signature-initials.ts";

test("extractSignatureInitials ignores prepositions and connectors", () => {
  assert.equal(extractSignatureInitials("Maria de Fátima dos Santos"), "MFS");
  assert.equal(extractSignatureInitials("João da Silva e Souza"), "JSS");
  assert.equal(extractSignatureInitials("KÉSIA BRANDÃO TESTE RUBEUS"), "KBTR");
});

test("extractSignatureInitials strips leading d' apostrophe prefixes", () => {
  assert.equal(extractSignatureInitials("Pedro d'Ávila"), "PA");
  assert.equal(extractSignatureInitials("Ana D’Angelo"), "AA");
});

test("extractSignatureInitials handles single-word names and extra whitespace safely", () => {
  assert.equal(extractSignatureInitials("Ulisses"), "UL");
  assert.equal(
    extractSignatureInitials("   Maria   de   Fátima   dos   Santos   "),
    "MFS",
  );
  assert.equal(extractSignatureInitials("   "), "");
  assert.equal(extractSignatureInitials("da de dos"), "D");
});
