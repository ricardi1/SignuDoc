import assert from "node:assert/strict";
import { test } from "node:test";

import { extractSignatureInitials } from "./signature-initials.ts";

test("extracts initials ignoring Portuguese and European prepositions/connectors", () => {
  assert.equal(extractSignatureInitials("Maria de Fátima dos Santos"), "MFS");
  assert.equal(extractSignatureInitials("João da Silva e Souza"), "JSS");
  assert.equal(extractSignatureInitials("KÉSIA BRANDÃO TESTE RUBEUS"), "KBTR");
  assert.equal(extractSignatureInitials("Ludwig van Beethoven"), "LB");
  assert.equal(extractSignatureInitials("Otto von Bismarck"), "OB");
  assert.equal(extractSignatureInitials("Gabriel García y Márquez"), "GGM");
});

test("handles apostrophe prefixes like d'Ávila and D'Angelo", () => {
  assert.equal(extractSignatureInitials("Pedro d'Ávila"), "PA");
  assert.equal(extractSignatureInitials("Ana D'Angelo"), "AA");
  assert.equal(extractSignatureInitials("Lucas d’Oliveira Santos"), "LOS");
});

test("handles single-word, whitespace, and all-ignored fallbacks", () => {
  assert.equal(extractSignatureInitials("  Carlos  "), "CA");
  assert.equal(extractSignatureInitials("A"), "A");
  assert.equal(extractSignatureInitials("de da do"), "D");
  assert.equal(extractSignatureInitials("   "), "");
});
