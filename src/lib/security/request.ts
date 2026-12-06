import { extractClientIp, getTrustedProxyHeader } from "../client-ip.ts";

type IpEnv = Record<string, string | undefined>;

export function getClientIpHeaderNames(env: IpEnv = process.env): string[] {
  const trustedHeader = getTrustedProxyHeader(env);
  if (trustedHeader) {
    return [trustedHeader];
  }
  return env.VERCEL === "1"
    ? ["cf-connecting-ip", "x-vercel-forwarded-for", "x-forwarded-for", "x-real-ip", "forwarded"]
    : ["cf-connecting-ip", "x-forwarded-for", "x-real-ip", "forwarded"];
}

export function getClientIpAddress(
  headers: Headers,
  env: IpEnv = process.env,
): string | null {
  const ip = extractClientIp(headers, env);
  return ip === "unknown" ? null : ip;
}

export function getRequestUserAgent(headers: Headers): string | null {
  // A header sent with no value reads as "", which the audit schema
  // rejects; it counts as no user agent at all.
  return headers.get("user-agent")?.trim() || null;
}

/** Who made a request, as the audit trail records it. */
export type RequestClient = {
  ipAddress?: string | null;
  userAgent?: string | null;
};

export function getRequestClient(
  headers: Headers | null | undefined,
  env: IpEnv = process.env,
): { ipAddress: string | null; userAgent: string | null } {
  if (!headers) {
    return { ipAddress: null, userAgent: null };
  }

  return {
    ipAddress: getClientIpAddress(headers, env),
    userAgent: getRequestUserAgent(headers),
  };
}

export function getRequestPathname(request: Request): string {
  try {
    return new URL(request.url).pathname;
  } catch {
    return "/";
  }
}
