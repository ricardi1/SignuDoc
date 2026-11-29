// Why a PDF could not be shown in the editor, in words a sender can act on.
// Kept apart from the upload page so it can be tested without a browser.

export const LOCKED_PDF_MESSAGE =
  "Este PDF está protegido por senha ou criptografado. Envie um PDF desbloqueado.";

export const PREVIEW_UNAVAILABLE_MESSAGE =
  "Não foi possível renderizar este PDF no editor. Exporte-o como um PDF padrão e tente novamente.";

/**
 * PDF.js refuses a file that needs a password to open with a
 * PasswordException before anything is uploaded. That is the same refusal
 * the server gives an encrypted file, so it gets the same message, not the
 * render failure every other preview error gets (issue #54).
 */
export function describePdfPreviewFailure(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "PasswordException"
  ) {
    return LOCKED_PDF_MESSAGE;
  }

  return PREVIEW_UNAVAILABLE_MESSAGE;
}
