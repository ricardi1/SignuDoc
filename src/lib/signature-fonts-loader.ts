import {
  Allura,
  Caveat,
  Dancing_Script,
  Great_Vibes,
  Pacifico,
} from "next/font/google";

export const dancingScriptFont = Dancing_Script({
  display: "swap",
  subsets: ["latin", "latin-ext"],
  variable: "--font-sig-dancing-script",
  weight: ["600", "700"],
});

export const greatVibesFont = Great_Vibes({
  display: "swap",
  subsets: ["latin", "latin-ext"],
  variable: "--font-sig-great-vibes",
  weight: "400",
});

export const caveatFont = Caveat({
  display: "swap",
  subsets: ["latin", "latin-ext"],
  variable: "--font-sig-caveat",
  weight: ["600", "700"],
});

export const alluraFont = Allura({
  display: "swap",
  subsets: ["latin", "latin-ext"],
  variable: "--font-sig-allura",
  weight: "400",
});

export const pacificoFont = Pacifico({
  display: "swap",
  subsets: ["latin", "latin-ext"],
  variable: "--font-sig-pacifico",
  weight: "400",
});

export const SIGNATURE_FONT_VARIABLES_CLASSNAME = [
  dancingScriptFont.variable,
  greatVibesFont.variable,
  caveatFont.variable,
  alluraFont.variable,
  pacificoFont.variable,
].join(" ");
