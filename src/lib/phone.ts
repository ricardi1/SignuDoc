// Brazilian WhatsApp phone formatting and normalization (DDI 55).

export function stripPhoneDigits(value: string): string {
  return value.replace(/\D/g, "");
}

/**
 * Masks a phone number for safe operational logging (LGPD),
 * preserving only the first 4 and last 4 digits when length >= 8.
 */
export function maskPhoneForLog(phone: string): string {
  const digits = stripPhoneDigits(phone);
  if (digits.length < 8) {
    return "***";
  }
  return `${digits.slice(0, 4)}*****${digits.slice(-4)}`;
}

/**
 * Strips leading Brazil DDI (55) when formatting a stored normalized number
 * (12 or 13 digits starting with 55) back into local display format.
 */
function toLocalBrazilDigits(value: string): string {
  const digits = stripPhoneDigits(value);

  if (
    (digits.length === 12 || digits.length === 13) &&
    digits.startsWith("55")
  ) {
    return digits.slice(2);
  }

  return digits.slice(0, 11);
}

/**
 * Formats a Brazilian phone number progressively as "(00) 00000-0000"
 * (or "(00) 0000-0000" for 10-digit numbers).
 */
export function formatBrazilPhone(value: string): string {
  const digits = toLocalBrazilDigits(value);

  if (digits.length === 0) {
    return "";
  }

  if (digits.length <= 2) {
    return `(${digits}`;
  }

  if (digits.length <= 6) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  }

  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }

  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
}

/**
 * Validates a Brazilian phone number (10 or 11 local digits, with or without
 * leading country code 55).
 */
export function isValidBrazilPhone(value: string): boolean {
  const digits = stripPhoneDigits(value);

  if (digits.length === 10 || digits.length === 11) {
    return true;
  }

  if (
    (digits.length === 12 || digits.length === 13) &&
    digits.startsWith("55")
  ) {
    return true;
  }

  return false;
}

/**
 * Normalizes a Brazilian phone number to digits-only with DDI 55
 * (e.g. "(11) 99999-8888" -> "5511999998888"). Returns null if empty.
 */
export function normalizeBrazilPhone(
  value: string | null | undefined,
): string | null {
  if (!value) {
    return null;
  }

  const digits = stripPhoneDigits(value);
  if (digits.length === 0) {
    return null;
  }

  if (
    (digits.length === 12 || digits.length === 13) &&
    digits.startsWith("55")
  ) {
    return digits;
  }

  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }

  return digits;
}
