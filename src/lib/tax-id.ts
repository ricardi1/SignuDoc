// Brazilian tax ID (CPF and CNPJ) formatting and check-digit validation.

export function stripTaxId(value: string): string {
  return value.replace(/\D/g, "").slice(0, 14);
}

/**
 * Formats a CPF (up to 11 digits: 000.000.000-00) or CNPJ (12-14 digits:
 * 00.000.000/0000-00) progressively as the user types.
 */
export function formatTaxId(value: string): string {
  const digits = stripTaxId(value);

  if (digits.length <= 11) {
    if (digits.length <= 3) {
      return digits;
    }
    if (digits.length <= 6) {
      return `${digits.slice(0, 3)}.${digits.slice(3)}`;
    }
    if (digits.length <= 9) {
      return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
    }
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  }

  if (digits.length <= 12) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  }

  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

export function isValidCpf(value: string): boolean {
  const digits = value.replace(/\D/g, "");

  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += Number(digits[i]) * (10 - i);
  }
  const firstCheck = (sum * 10) % 11 === 10 ? 0 : (sum * 10) % 11;
  if (firstCheck !== Number(digits[9])) {
    return false;
  }

  sum = 0;
  for (let i = 0; i < 10; i += 1) {
    sum += Number(digits[i]) * (11 - i);
  }
  const secondCheck = (sum * 10) % 11 === 10 ? 0 : (sum * 10) % 11;
  return secondCheck === Number(digits[10]);
}

export function isValidCnpj(value: string): boolean {
  const digits = value.replace(/\D/g, "");

  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) {
    return false;
  }

  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(digits[i]) * weights1[i]!;
  }
  const rem1 = sum % 11;
  const firstCheck = rem1 < 2 ? 0 : 11 - rem1;
  if (firstCheck !== Number(digits[12])) {
    return false;
  }

  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  sum = 0;
  for (let i = 0; i < 13; i += 1) {
    sum += Number(digits[i]) * weights2[i]!;
  }
  const rem2 = sum % 11;
  const secondCheck = rem2 < 2 ? 0 : 11 - rem2;
  return secondCheck === Number(digits[13]);
}

export function isValidTaxId(value: string): boolean {
  const digits = value.replace(/\D/g, "");

  if (digits.length === 11) {
    return isValidCpf(digits);
  }

  if (digits.length === 14) {
    return isValidCnpj(digits);
  }

  return false;
}

export function normalizeTaxId(
  value: string | null | undefined,
): string | null {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const digits = trimmed.replace(/\D/g, "");
  if (!digits) {
    return null;
  }

  return formatTaxId(digits);
}

export function formatTaxIdLabel(value: string): string {
  const digits = value.replace(/\D/g, "");
  const formatted = formatTaxId(value);

  if (digits.length === 11) {
    return `CPF: ${formatted}`;
  }

  if (digits.length === 14) {
    return `CNPJ: ${formatted}`;
  }

  return `CPF/CNPJ: ${value}`;
}
