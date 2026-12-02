export const SIGNATURE_FONTS = [
  {
    cssVar: "--font-sig-dancing-script",
    fontFamily: "Dancing Script",
    id: "dancing-script",
    label: "Dancing Script",
    sampleStyle: "Cursiva fluida e elegante",
  },
  {
    cssVar: "--font-sig-great-vibes",
    fontFamily: "Great Vibes",
    id: "great-vibes",
    label: "Great Vibes",
    sampleStyle: "Caligrafia clássica formal",
  },
  {
    cssVar: "--font-sig-caveat",
    fontFamily: "Caveat",
    id: "caveat",
    label: "Caveat",
    sampleStyle: "Manuscrita natural e legível",
  },
  {
    cssVar: "--font-sig-allura",
    fontFamily: "Allura",
    id: "allura",
    label: "Allura",
    sampleStyle: "Traço fino sofisticado",
  },
  {
    cssVar: "--font-sig-pacifico",
    fontFamily: "Pacifico",
    id: "pacifico",
    label: "Pacifico",
    sampleStyle: "Marcante e estilizada",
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
