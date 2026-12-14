import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number(p));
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
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  if (lower.startsWith("::ffff:")) {
    const mappedV4 = lower.slice(7);
    if (net.isIPv4(mappedV4)) return isPrivateIpv4(mappedV4);
  }
  if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // ULA fc00::/7
  if (lower.startsWith("fe80")) return true; // link-local fe80::/10
  if (lower.startsWith("ff")) return true; // multicast
  return false;
}

export function isDisallowedIpAddress(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) return isPrivateIpv6(ip);
  return true;
}

export async function assertSafeOutboundUrl(
  rawUrl: string,
  options?: { skipDnsLookup?: boolean }
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid outbound webhook URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Outbound webhook URL must use HTTPS.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Outbound webhook URL must not contain embedded credentials.");
  }

  const host = parsed.hostname.toLowerCase();
  if (!host) {
    throw new Error("Outbound webhook hostname is empty.");
  }

  const blockedHosts = new Set([
    "localhost",
    "localhost.localdomain",
    "metadata.google.internal",
    "169.254.169.254",
  ]);
  if (
    blockedHosts.has(host) ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    throw new Error(`Blocked internal or reserved hostname '${host}'.`);
  }

  if (net.isIP(host)) {
    if (isDisallowedIpAddress(host)) {
      throw new Error(`Blocked private or loopback IP target '${host}'.`);
    }
    return parsed;
  }

  if (!options?.skipDnsLookup) {
    let records: Array<{ address: string }>;
    try {
      records = await dns.lookup(host, { all: true });
    } catch {
      throw new Error(`Unable to resolve outbound webhook hostname '${host}'.`);
    }
    if (!records || records.length === 0) {
      throw new Error(`No DNS records found for '${host}'.`);
    }
    for (const rec of records) {
      if (isDisallowedIpAddress(rec.address)) {
        throw new Error(`Hostname '${host}' resolved to a disallowed internal IP.`);
      }
    }
  }

  return parsed;
}

export function extractClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return headers.get("x-real-ip")?.trim() || "127.0.0.1";
}

export function hashClientIp(ip: string): string {
  return crypto.createHash("sha256").update(`payrollguard:${ip}`).digest("hex").slice(0, 32);
}
