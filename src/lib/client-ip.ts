import { isIP } from "node:net";

type IpEnv = Record<string, string | undefined>;

let warnedMissingTrustedProxyHeader = false;

export function getTrustedProxyHeader(env: IpEnv = process.env): string | null {
  const raw = env.TRUSTED_PROXY_HEADER?.trim().toLowerCase();
  return raw ? raw : null;
}

export function warnMissingTrustedProxyHeaderOnce(env: IpEnv = process.env): void {
  if (warnedMissingTrustedProxyHeader) {
    return;
  }
  if (env.NODE_ENV !== "production") {
    return;
  }
  warnedMissingTrustedProxyHeader = true;
  console.warn(
    "[SignuDoc Security] TRUSTED_PROXY_HEADER não está configurada em produção. " +
      "Defina TRUSTED_PROXY_HEADER=cf-connecting-ip (ou o cabeçalho injetado pelo seu proxy reverso confiável) " +
      "para impedir spoofing de IP em certificados PDF e rate limits.",
  );
}

/**
 * Strips quotes, brackets, ports, and IPv4-mapped IPv6 prefix (`::ffff:`),
 * returning a validated IP string or `null` if invalid.
 */
function normalizeIpCandidate(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }

  let value = raw.trim();
  if (!value) {
    return null;
  }

  // Strip surrounding quotes (common in RFC 7239 Forwarded header)
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }

  if (!value || value.toLowerCase() === "unknown" || value.startsWith("_")) {
    return null;
  }

  // Handle bracketed IPv6 with optional port: [2001:db8::1]:443
  if (value.startsWith("[")) {
    const closeIdx = value.indexOf("]");
    if (closeIdx === -1) {
      return null;
    }
    value = value.slice(1, closeIdx);
  } else {
    // Handle IPv4 with port: 189.10.20.30:54321 (only a single colon)
    const firstColon = value.indexOf(":");
    const lastColon = value.lastIndexOf(":");
    if (firstColon !== -1 && firstColon === lastColon) {
      value = value.slice(0, firstColon);
    }
  }

  // Normalize IPv4-mapped IPv6 addresses (e.g. ::ffff:189.10.20.30 -> 189.10.20.30)
  if (value.toLowerCase().startsWith("::ffff:")) {
    const mapped = value.slice(7);
    if (isIP(mapped) === 4) {
      value = mapped;
    }
  }

  return isIP(value) !== 0 ? value : null;
}

/**
 * Returns true if the IP belongs to a private, loopback, link-local, or ULA range
 * (127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, ::1, fc00::/7, etc.).
 */
export function isPrivateIp(ip: string): boolean {
  const normalized = normalizeIpCandidate(ip);
  if (!normalized) {
    return false;
  }

  const version = isIP(normalized);

  if (version === 4) {
    const [a = 0, b = 0] = normalized.split(".").map(Number);

    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  }

  if (version === 6) {
    const lower = normalized.toLowerCase();
    return (
      lower === "::1" ||
      lower === "::" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe80:")
    );
  }

  return false;
}

/**
 * Extracts all valid IP candidates from an RFC 7239 `Forwarded` header (`for=...`).
 */
function parseForwardedHeader(value: string | null): string[] {
  if (!value) {
    return [];
  }

  const results: string[] = [];
  const entries = value.split(",");

  for (const entry of entries) {
    const params = entry.split(";");
    for (const param of params) {
      const trimmed = param.trim();
      if (trimmed.toLowerCase().startsWith("for=")) {
        const candidate = normalizeIpCandidate(trimmed.slice(4));
        if (candidate) {
          results.push(candidate);
        }
      }
    }
  }

  return results;
}

function resolveHeaders(reqOrHeaders: Request | Headers): Headers {
  return reqOrHeaders instanceof Headers ? reqOrHeaders : reqOrHeaders.headers;
}

/**
 * Extracts the real client IP behind reverse proxies (Traefik/Coolify/Nginx/Cloudflare).
 *
 * When `TRUSTED_PROXY_HEADER` is configured (e.g. `cf-connecting-ip`), ONLY that header is
 * inspected — `x-forwarded-for`, `x-real-ip`, and `forwarded` are ignored to prevent IP spoofing.
 *
 * Fallback precedence (when `TRUSTED_PROXY_HEADER` is unset):
 * 1. `cf-connecting-ip`
 * 2. `x-forwarded-for` (first valid non-private IP; falls back to first valid IP)
 * 3. `x-real-ip`
 * 4. `forwarded` (`for=` per RFC 7239)
 * 5. `req.ip` (if present) or `'unknown'`
 */
export function extractClientIp(
  reqOrHeaders: Request | Headers,
  env: IpEnv = process.env,
): string {
  const headers = resolveHeaders(reqOrHeaders);
  const trustedHeader = getTrustedProxyHeader(env);

  if (trustedHeader) {
    const rawValue = headers.get(trustedHeader);
    if (!rawValue) {
      return "unknown";
    }

    if (trustedHeader === "x-forwarded-for") {
      for (const part of rawValue.split(",")) {
        const candidate = normalizeIpCandidate(part);
        if (candidate) {
          return candidate;
        }
      }
      return "unknown";
    }

    if (trustedHeader === "forwarded") {
      const forwardedCandidates = parseForwardedHeader(rawValue);
      return forwardedCandidates[0] ?? "unknown";
    }

    return normalizeIpCandidate(rawValue) ?? "unknown";
  }

  warnMissingTrustedProxyHeaderOnce(env);

  let firstPrivateFallback: string | null = null;

  const rememberFallback = (ip: string) => {
    if (!firstPrivateFallback) {
      firstPrivateFallback = ip;
    }
  };

  // 1. cf-connecting-ip
  const cfIp = normalizeIpCandidate(headers.get("cf-connecting-ip"));
  if (cfIp) {
    if (!isPrivateIp(cfIp)) {
      return cfIp;
    }
    rememberFallback(cfIp);
  }

  // 2. x-forwarded-for (select first valid non-private IP; keep first valid if all private)
  const xffRaw = headers.get("x-forwarded-for");
  if (xffRaw) {
    const candidates = xffRaw
      .split(",")
      .map((part) => normalizeIpCandidate(part))
      .filter((ip): ip is string => ip !== null);

    for (const ip of candidates) {
      if (!isPrivateIp(ip)) {
        return ip;
      }
      rememberFallback(ip);
    }
  }

  // 3. x-real-ip
  const realIp = normalizeIpCandidate(headers.get("x-real-ip"));
  if (realIp) {
    if (!isPrivateIp(realIp)) {
      return realIp;
    }
    rememberFallback(realIp);
  }

  // 4. forwarded (RFC 7239 for=)
  const forwardedCandidates = parseForwardedHeader(headers.get("forwarded"));
  for (const ip of forwardedCandidates) {
    if (!isPrivateIp(ip)) {
      return ip;
    }
    rememberFallback(ip);
  }

  // 5. Fallback to private IP found in headers, or req.ip, or 'unknown'
  if (firstPrivateFallback) {
    return firstPrivateFallback;
  }

  if (!(reqOrHeaders instanceof Headers)) {
    const reqIp = (reqOrHeaders as Request & { ip?: string }).ip;
    const normalizedReqIp = normalizeIpCandidate(reqIp);
    if (normalizedReqIp) {
      return normalizedReqIp;
    }
  }

  return "unknown";
}
