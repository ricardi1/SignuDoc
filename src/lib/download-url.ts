/**
 * Appends `download=1` safely to a relative or absolute URL without ever
 * creating a duplicate `?` query separator (e.g. `?kind=signed&download=1`).
 */
export function appendDownloadParam(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) {
    return trimmed;
  }

  try {
    const isAbsolute = /^https?:\/\//i.test(trimmed);
    const parsed = new URL(trimmed, "http://localhost");
    parsed.searchParams.set("download", "1");

    if (isAbsolute) {
      return parsed.toString();
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    if (/(?:[?&])download=1(?:&|$)/.test(trimmed)) {
      return trimmed;
    }
    return trimmed.includes("?")
      ? `${trimmed}&download=1`
      : `${trimmed}?download=1`;
  }
}
