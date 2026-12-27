import dns from "node:dns/promises";
import net from "node:net";

export class UnsafeUrlError extends Error {
  statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

/**
 * Strictly validates an external user-facing URL (e.g. learning resources, practice sources).
 * Allows only http:// and https:// with no embedded credentials.
 */
export function validateExternalHttpUrl(rawUrl: unknown, allowAutoHttps = false): string {
  if (typeof rawUrl !== "string") {
    throw new UnsafeUrlError("URL must be a string.");
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new UnsafeUrlError("URL is required.");
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    // Reject explicit dangerous schemes like javascript:, data:, vbscript:, file:, etc.
    if (/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
      throw new UnsafeUrlError("Only http:// and https:// URLs are allowed.");
    }
    if (allowAutoHttps) {
      candidate = `https://${candidate}`;
    } else {
      throw new UnsafeUrlError("URL must start with http:// or https://.");
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new UnsafeUrlError("Invalid URL format.");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new UnsafeUrlError("Only http:// and https:// URLs are allowed.");
  }
  if (parsed.username || parsed.password) {
    throw new UnsafeUrlError("URLs containing embedded credentials are not allowed.");
  }
  if (!parsed.hostname || parsed.hostname.length > 253) {
    throw new UnsafeUrlError("Invalid URL hostname.");
  }
  const normalized = parsed.toString();
  if (normalized.length > 2048) {
    throw new UnsafeUrlError("URL is too long.");
  }
  return normalized;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // fc00::/7 ULA
  if (lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) {
    return true; // fe80::/10 link-local
  }
  if (lower.startsWith("ff")) return true; // multicast
  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:169.254.169.254)
  if (lower.startsWith("::ffff:")) {
    const v4 = lower.slice(7);
    if (net.isIPv4(v4)) {
      return isPrivateOrReservedIpv4(v4);
    }
    return true;
  }
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateOrReservedIpv4(ip);
  if (family === 6) return isPrivateOrReservedIpv6(ip);
  return true;
}

function isLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h === "metadata.google.internal"
  );
}

/**
 * Validates an AI provider baseUrl against SSRF and credential exfiltration risks.
 * - Requires https:// unless explicitly opting into local dev endpoints via ALLOW_LOCAL_AI_BASE_URL="true" outside production.
 * - Rejects credentials in URL, localhost, internal hostnames, and private/link-local/metadata IP ranges.
 */
export function validateAiBaseUrlSync(rawUrl: string): string {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed || trimmed === "local") return trimmed;

  const allowLocalDev =
    process.env.NODE_ENV !== "production" && process.env.ALLOW_LOCAL_AI_BASE_URL === "true";

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new UnsafeUrlError("Invalid AI provider base URL.");
  }

  if (parsed.username || parsed.password) {
    throw new UnsafeUrlError("AI provider base URL must not contain embedded credentials.");
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const isHttp = parsed.protocol === "http:";
  const isHttps = parsed.protocol === "https:";

  if (!isHttps && !(allowLocalDev && isHttp)) {
    throw new UnsafeUrlError("AI provider base URL must use HTTPS.");
  }

  if (!allowLocalDev) {
    if (isLocalHostname(host)) {
      throw new UnsafeUrlError("AI provider base URL cannot target localhost or internal hostnames.");
    }
    if (net.isIP(host) && isBlockedIpAddress(host)) {
      throw new UnsafeUrlError("AI provider base URL cannot target private, loopback, or metadata IP addresses.");
    }
  }

  return parsed.toString().replace(/\/+$/, "");
}

/**
 * Runtime DNS verification executed right before outbound fetch() to guard against DNS rebinding to private IPs.
 */
export async function assertSafeOutboundAiUrl(rawUrl: string): Promise<string> {
  const validated = validateAiBaseUrlSync(rawUrl);
  const allowLocalDev =
    process.env.NODE_ENV !== "production" && process.env.ALLOW_LOCAL_AI_BASE_URL === "true";
  if (allowLocalDev) return validated;

  const parsed = new URL(validated);
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (isBlockedIpAddress(host)) {
      throw new UnsafeUrlError("Blocked outbound request to private or reserved IP address.");
    }
    return validated;
  }

  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      throw new UnsafeUrlError("AI provider hostname could not be resolved.");
    }
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        throw new UnsafeUrlError("AI provider hostname resolves to a disallowed private or metadata IP address.");
      }
    }
  } catch (err) {
    if (err instanceof UnsafeUrlError) throw err;
    throw new UnsafeUrlError("AI provider hostname verification failed.");
  }

  return validated;
}
