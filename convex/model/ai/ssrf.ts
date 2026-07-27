/**
 * Z7 — SSRF guard for server-side fetches of user-supplied URLs.
 *
 * Policy: only http(s), and only *named* public hosts. Every IP literal is
 * rejected outright (IPv6, dotted IPv4, and decimal/hex/octal obfuscations —
 * the WHATWG URL parser canonicalizes most of those to dotted form anyway),
 * as are the reserved names that resolve to internal infrastructure. The same
 * check must run on every redirect hop; DNS re-resolution is out of reach
 * here, so this is the strongest guarantee a pure module can give.
 */

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

/** Reserved name suffixes that address internal infrastructure. */
const BLOCKED_SUFFIXES = [".internal", ".local", ".localhost", ".home.arpa"];

/** A hostname made purely of numeric parts (decimal, hex, or octal) is an
 * address, not a name — `2130706433` and `0x7f.0.0.1` both reach 127.0.0.1. */
function isNumericHost(hostname: string): boolean {
  const numericPart = /^(0x[0-9a-f]+|\d+)$/i;
  const parts = hostname.split(".");
  return parts.every((part) => part !== "" && numericPart.test(part));
}

function isIpLiteral(hostname: string): boolean {
  // URL.hostname keeps IPv6 literals bracketed ("[::1]").
  if (hostname.startsWith("[") || hostname.includes(":")) {
    return true;
  }
  return isNumericHost(hostname);
}

/**
 * Parse and vet a user-supplied URL. Returns the parsed URL, or throws
 * UnsafeUrlError — which callers must classify as a permanent failure
 * (retrying an unsafe URL can never make it safe).
 */
export function assertSafeUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("Not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UnsafeUrlError(`Blocked scheme: ${url.protocol}`);
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host === "" || host === "localhost") {
    throw new UnsafeUrlError("Blocked host");
  }
  if (BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    throw new UnsafeUrlError("Blocked internal hostname");
  }
  if (isIpLiteral(host)) {
    throw new UnsafeUrlError("IP-literal hosts are not allowed");
  }
  return url;
}
