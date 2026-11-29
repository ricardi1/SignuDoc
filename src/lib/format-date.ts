// Standardized Brazilian date and time formatting in America/Sao_Paulo (BRT/UTC-3).

export const BRAZIL_TIME_ZONE = "America/Sao_Paulo";

const brazilDateTimeFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  hour: "2-digit",
  hour12: false,
  minute: "2-digit",
  month: "2-digit",
  timeZone: BRAZIL_TIME_ZONE,
  year: "numeric",
});

const brazilDateFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  timeZone: BRAZIL_TIME_ZONE,
  year: "numeric",
});

function extractParts(
  formatter: Intl.DateTimeFormat,
  date: Date,
): Record<string, string> {
  const result: Record<string, string> = {};

  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") {
      result[part.type] = part.value;
    }
  }

  return result;
}

/** Formats a Date as "DD/MM/AAAA HH:mm" in America/Sao_Paulo. */
export function formatBrazilDateTime(date: Date): string {
  const parts = extractParts(brazilDateTimeFormatter, date);
  const hour = parts.hour === "24" ? "00" : parts.hour;

  return `${parts.day}/${parts.month}/${parts.year} ${hour}:${parts.minute}`;
}

/** Formats a Unix timestamp (in seconds) as "DD/MM/AAAA HH:mm" in America/Sao_Paulo. */
export function formatBrazilDateTimeFromUnix(unixSeconds: number): string {
  return formatBrazilDateTime(new Date(unixSeconds * 1000));
}

/** Formats a Date as "DD/MM/AAAA" in America/Sao_Paulo. */
export function formatBrazilDate(date: Date): string {
  const parts = extractParts(brazilDateFormatter, date);

  return `${parts.day}/${parts.month}/${parts.year}`;
}

/** Formats a Unix timestamp (in seconds) as "DD/MM/AAAA" in America/Sao_Paulo. */
export function formatBrazilDateFromUnix(unixSeconds: number): string {
  return formatBrazilDate(new Date(unixSeconds * 1000));
}
