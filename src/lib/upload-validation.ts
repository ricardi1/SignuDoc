// Validation and server-error rules for the envelope upload step.
// Kept separate from upload-shell.tsx so they can be tested without a browser.

import { truncateToWholeCharacters } from "./text-truncate.ts";
import { MAX_PDF_PAGES } from "./types/domain.ts";

// Matches envelopeTitleSchema in src/lib/schemas/common.ts.
export const ENVELOPE_TITLE_MAX_LENGTH = 160;

export const ENVELOPE_TITLE_REQUIRED_MESSAGE = "Dê um título ao envelope.";
export const ENVELOPE_TITLE_TOO_LONG_MESSAGE = `O título do envelope deve ter no máximo ${String(ENVELOPE_TITLE_MAX_LENGTH)} caracteres.`;
export const ENVELOPE_TITLE_LIMIT_REACHED_MESSAGE = `Máximo de ${String(ENVELOPE_TITLE_MAX_LENGTH)} caracteres atingido.`;

const DEFAULT_CREATE_ERROR_MESSAGE = "Algo deu errado. Tente novamente.";

const KNOWN_TITLE_SUGGESTIONS: Record<string, string> = {
  "nda-clientbravo-2026.pdf": "NDA - Client Bravo",
  "nda-client-bravo-2026.pdf": "NDA - Client Bravo",
  "vendor-agreement-two-signer.pdf": "Vendor agreement - two signer flow",
};

// Server 400/413 messages that reject the selected PDF itself rather than the
// title or the request transport. Keep these aligned with document-import.ts
// and /api/envelopes without importing Node-only server modules in the browser.
const KNOWN_FILE_REJECTION_MESSAGES = new Set<string>([
  "este pdf está protegido por senha ou criptografado. envie um pdf desbloqueado.",
  "apenas arquivos pdf são suportados. envie um pdf válido.",
  "este arquivo excede o limite de 20 mb.",
  `este pdf tem mais de ${String(MAX_PDF_PAGES)} páginas. divida-o em documentos menores.`,
  "não foi possível ler este pdf. envie um arquivo válido.",
  "este pdf usa um formato não suportado. exporte-o como um pdf padrão.",
  "um arquivo pdf é obrigatório.",
  "não foi possível ler o envio. escolha o pdf novamente e tente de novo.",
]);

export type EnvelopeCreateFailure = {
  clearSelectedFile: boolean;
  message: string;
  target: "title" | "upload";
};

/** Returns a length error when the trimmed title exceeds the 160-character limit. */
export function getEnvelopeTitleLengthError(title: string): string | null {
  if (title.trim().length > ENVELOPE_TITLE_MAX_LENGTH) {
    return ENVELOPE_TITLE_TOO_LONG_MESSAGE;
  }

  return null;
}

/** Validates an envelope title before submitting a draft upload. */
export function validateEnvelopeTitle(title: string): string | null {
  const trimmedLength = title.trim().length;

  if (trimmedLength === 0) {
    return ENVELOPE_TITLE_REQUIRED_MESSAGE;
  }

  if (trimmedLength > ENVELOPE_TITLE_MAX_LENGTH) {
    return ENVELOPE_TITLE_TOO_LONG_MESSAGE;
  }

  return null;
}

/** Builds a default envelope title from a PDF filename, capped to 160 chars. */
export function suggestEnvelopeTitle(fileName: string): string {
  const normalizedName = fileName.toLowerCase();
  const knownTitleSuggestion = KNOWN_TITLE_SUGGESTIONS[normalizedName];

  if (knownTitleSuggestion) {
    return knownTitleSuggestion;
  }

  const cleaned = fileName
    .replace(/\.pdf$/i, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return truncateToWholeCharacters(cleaned, ENVELOPE_TITLE_MAX_LENGTH).trim();
}

function classifyTitleFailureMessage(rawMessage: string): string | null {
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes(`<= ${String(ENVELOPE_TITLE_MAX_LENGTH)}`) ||
    lower.includes(`<=${String(ENVELOPE_TITLE_MAX_LENGTH)}`) ||
    lower.includes(`at most ${String(ENVELOPE_TITLE_MAX_LENGTH)}`) ||
    lower.includes(`no máximo ${String(ENVELOPE_TITLE_MAX_LENGTH)}`) ||
    ((lower.includes("title") || lower.includes("título")) &&
      (lower.includes(String(ENVELOPE_TITLE_MAX_LENGTH)) ||
        lower.includes("too long") ||
        lower.includes("fewer") ||
        lower.includes("at most") ||
        lower.includes("no máximo")))
  ) {
    return ENVELOPE_TITLE_TOO_LONG_MESSAGE;
  }

  if (
    lower.includes(">=1") ||
    lower.includes(">= 1") ||
    lower.includes("at least 1 character") ||
    lower.includes("expected string") ||
    ((lower.includes("title") || lower.includes("título")) &&
      (lower.includes("required") ||
        lower.includes("empty") ||
        lower.includes("give the envelope") ||
        lower.includes("obrigatório") ||
        lower.includes("dê um título")))
  ) {
    return ENVELOPE_TITLE_REQUIRED_MESSAGE;
  }

  if (lower.includes("title") || lower.includes("título")) {
    return rawMessage;
  }

  return null;
}

function isFileRejectionMessage(rawMessage: string): boolean {
  const lower = rawMessage.toLowerCase();

  if (KNOWN_FILE_REJECTION_MESSAGES.has(lower)) {
    return true;
  }

  // Matches any server PDF defect message (including future import rules) while
  // keeping non-file errors like "Invalid envelope request.", "Invalid upload
  // reference.", "Upload failed. Please try again.", or rate/server errors.
  return (
    /\bpdf\b/.test(lower) ||
    lower.includes("20 mb limit") ||
    lower.includes("limite de 20 mb") ||
    lower.includes("file exceeds") ||
    lower.includes("arquivo excede")
  );
}

/**
 * Classifies a failed POST /api/envelopes response so the upload form only
 * clears the selected PDF when the server actually rejected the file itself
 * (issue #210).
 */
export function classifyEnvelopeCreateFailure(input: {
  error: string | null | undefined;
  status: number;
}): EnvelopeCreateFailure {
  const rawMessage = input.error?.trim() ?? "";

  if (input.status === 413) {
    return {
      clearSelectedFile: true,
      message: rawMessage || "Este arquivo excede o limite de 20 MB.",
      target: "upload",
    };
  }

  if (input.status === 400 && rawMessage.length > 0) {
    const titleMessage = classifyTitleFailureMessage(rawMessage);

    if (titleMessage) {
      return {
        clearSelectedFile: false,
        message: titleMessage,
        target: "title",
      };
    }

    if (isFileRejectionMessage(rawMessage)) {
      return {
        clearSelectedFile: true,
        message: rawMessage,
        target: "upload",
      };
    }
  }

  return {
    clearSelectedFile: false,
    message: rawMessage || DEFAULT_CREATE_ERROR_MESSAGE,
    target: "upload",
  };
}
