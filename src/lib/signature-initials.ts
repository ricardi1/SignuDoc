const IGNORED_CONNECTORS = new Set([
  "da",
  "das",
  "de",
  "del",
  "della",
  "di",
  "do",
  "dos",
  "du",
  "e",
  "van",
  "von",
  "y",
]);

function stripLeadingApostrophePrefix(token: string): string {
  // Handle surnames like "d'Ávila", "D'Angelo", "d’Ávila"
  const stripped = token.replace(/^d['’]+/i, "");
  return stripped || token;
}

function stripDiacritics(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function firstLetterOf(token: string): string {
  const letters = Array.from(token).filter((ch) => /\p{L}/u.test(ch));
  return letters[0] ? stripDiacritics(letters[0]).toLocaleUpperCase("pt-BR") : "";
}

/**
 * Extracts uppercase initials from a full name for rubrica (`initials`) fields:
 * - Normalizes whitespace and splits into tokens
 * - Ignores Portuguese/European prepositions and connectors (de, da, do, das, dos, e, del, della, di, du, van, von, y)
 * - Strips leading `d'`/`d’` apostrophe prefixes (e.g. "Pedro d'Ávila" -> "PA")
 * - Single-word fallback: first 2 letters (or 1 if single character)
 * - All-ignored fallback: first letter of the first original token
 */
export function extractSignatureInitials(fullName: string): string {
  const normalized = fullName.trim().replace(/\s+/g, " ");
  if (!normalized) {
    return "";
  }

  const rawTokens = normalized.split(" ").filter(Boolean);
  const meaningfulTokens = rawTokens.filter(
    (token) => !IGNORED_CONNECTORS.has(token.toLocaleLowerCase("pt-BR")),
  );

  if (meaningfulTokens.length === 0) {
    return firstLetterOf(stripLeadingApostrophePrefix(rawTokens[0] ?? ""));
  }

  if (meaningfulTokens.length === 1) {
    const cleaned = stripLeadingApostrophePrefix(meaningfulTokens[0] ?? "");
    const letters = Array.from(cleaned).filter((ch) => /\p{L}/u.test(ch));
    return stripDiacritics(letters.slice(0, 2).join("")).toLocaleUpperCase(
      "pt-BR",
    );
  }

  return meaningfulTokens
    .map((token) => firstLetterOf(stripLeadingApostrophePrefix(token)))
    .join("");
}
