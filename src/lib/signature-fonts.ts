export const SIGNATURE_FONTS = [
  {
    cssVar: "--font-sig-dancing-script",
    fontFamily: "Dancing Script",
    id: "dancing-script",
    label: "Dancing Script",
    sampleStyle: "Cursiva fluida e elegante",
    weight: 600,
  },
  {
    cssVar: "--font-sig-great-vibes",
    fontFamily: "Great Vibes",
    id: "great-vibes",
    label: "Great Vibes",
    sampleStyle: "Caligrafia clássica formal",
    weight: 400,
  },
  {
    cssVar: "--font-sig-caveat",
    fontFamily: "Caveat",
    id: "caveat",
    label: "Caveat",
    sampleStyle: "Manuscrita natural e legível",
    weight: 600,
  },
  {
    cssVar: "--font-sig-allura",
    fontFamily: "Allura",
    id: "allura",
    label: "Allura",
    sampleStyle: "Traço fino sofisticado",
    weight: 400,
  },
  {
    cssVar: "--font-sig-pacifico",
    fontFamily: "Pacifico",
    id: "pacifico",
    label: "Pacifico",
    sampleStyle: "Marcante e estilizada",
    weight: 400,
  },
] as const;

export type SignatureFontOption = (typeof SIGNATURE_FONTS)[number];
export type SignatureFontId = SignatureFontOption["id"];
export type SignatureMode = "drawn" | "typed";

export const DEFAULT_SIGNATURE_FONT_ID: SignatureFontId = "dancing-script";

export function isSignatureFontId(
  value: string | null | undefined,
): value is SignatureFontId {
  return SIGNATURE_FONTS.some((font) => font.id === value);
}

export function getSignatureFontById(
  id: string | null | undefined,
): SignatureFontOption {
  return (
    SIGNATURE_FONTS.find((font) => font.id === id) ?? SIGNATURE_FONTS[0]
  );
}

const LOWERCASE_NAME_PREPOSITIONS = new Set([
  "da",
  "das",
  "de",
  "del",
  "do",
  "dos",
  "e",
]);

/**
 * Converts ALL-UPPERCASE names (common in ERP/RM records) into natural
 * Portuguese Title Case while preserving prepositions (da, de, do, das, dos, e).
 * Already mixed-case names are returned trimmed without alteration.
 */
export function formatInitialSignatureName(rawName: string): string {
  const trimmed = rawName.trim().replace(/\s+/g, " ");
  if (!trimmed) {
    return "";
  }

  const lettersOnly = trimmed.replace(/[^\p{L}]/gu, "");
  const isAllUpper =
    lettersOnly.length > 0 &&
    lettersOnly === lettersOnly.toLocaleUpperCase("pt-BR");

  if (!isAllUpper) {
    return trimmed;
  }

  return trimmed
    .toLocaleLowerCase("pt-BR")
    .split(" ")
    .map((word, index) => {
      if (index > 0 && LOWERCASE_NAME_PREPOSITIONS.has(word)) {
        return word;
      }
      const [first, ...rest] = Array.from(word);
      return first
        ? `${first.toLocaleUpperCase("pt-BR")}${rest.join("")}`
        : word;
    })
    .join(" ");
}

/**
 * Returns a concise display string for the compact font-picker cards
 * (first two significant words when the full name is long) so each
 * calligraphic style stays clearly readable without clipping.
 */
export function getCardPreviewSignatureName(name: string): string {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) {
    return "";
  }

  const parts = clean.split(" ");
  if (parts.length <= 2 || clean.length <= 18) {
    return clean;
  }

  // Include preposition if the 2nd word is one (e.g. "Maria da Silva")
  if (
    parts.length >= 3 &&
    LOWERCASE_NAME_PREPOSITIONS.has(parts[1].toLocaleLowerCase("pt-BR"))
  ) {
    return `${parts[0]} ${parts[1]} ${parts[2]}`;
  }

  return `${parts[0]} ${parts[1]}`;
}

export function formatSignatureMethodLabel(
  mode: string | null | undefined,
  fontId?: string | null,
): string | null {
  if (mode === "typed") {
    const font = fontId ? SIGNATURE_FONTS.find((f) => f.id === fontId) : null;
    return font ? `Digitada — ${font.label}` : "Digitada";
  }

  if (mode === "drawn") {
    return "Desenhada";
  }

  return null;
}
