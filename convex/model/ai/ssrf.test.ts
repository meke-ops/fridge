import { describe, expect, test } from "vitest";
import { UnsafeUrlError, assertSafeUrl } from "./ssrf";

// Z7 — user-supplied URLs are fetched server-side, so everything that could
// point the fetcher at internal infrastructure is rejected up front. The same
// check runs on every redirect hop (exercised in extract.test.ts).

describe("assertSafeUrl", () => {
  test("accepts plain public http(s) URLs and returns the parsed URL", () => {
    expect(assertSafeUrl("https://example.com/article").hostname).toBe(
      "example.com",
    );
    expect(assertSafeUrl("http://sub.example.co.uk/a?b=c").protocol).toBe(
      "http:",
    );
  });

  test.each([
    "ftp://example.com/file",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "data:text/html,hi",
    "gopher://example.com",
  ])("rejects non-http(s) scheme: %s", (url) => {
    expect(() => assertSafeUrl(url)).toThrow(UnsafeUrlError);
  });

  test("rejects unparseable input", () => {
    expect(() => assertSafeUrl("not a url")).toThrow(UnsafeUrlError);
    expect(() => assertSafeUrl("")).toThrow(UnsafeUrlError);
  });

  test.each([
    "http://localhost/admin",
    "http://LOCALHOST:8080/",
    "https://metadata.internal/computeMetadata",
    "https://printer.local/status",
  ])("rejects internal hostname: %s", (url) => {
    expect(() => assertSafeUrl(url)).toThrow(UnsafeUrlError);
  });

  test.each([
    "http://127.0.0.1/",
    "http://127.8.9.1/",
    "http://10.0.0.5/",
    "http://172.16.0.1/",
    "http://172.31.255.254/",
    "http://192.168.1.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://0.0.0.0/",
  ])("rejects private/reserved IPv4 literal: %s", (url) => {
    expect(() => assertSafeUrl(url)).toThrow(UnsafeUrlError);
  });

  test.each([
    // Public IPv4 literals are still IP literals — rejected wholesale; real
    // saved links use hostnames, and allowing raw IPs only helps an attacker.
    "http://8.8.8.8/",
    "http://93.184.216.34/page",
  ])("rejects public IPv4 literal too: %s", (url) => {
    expect(() => assertSafeUrl(url)).toThrow(UnsafeUrlError);
  });

  test.each([
    "http://[::1]/",
    "http://[fe80::1]/",
    "http://[fc00::1]/",
    "http://[fd12:3456::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[2001:db8::1]/",
  ])("rejects IPv6 literal: %s", (url) => {
    expect(() => assertSafeUrl(url)).toThrow(UnsafeUrlError);
  });

  test.each([
    // Numeric-obfuscated IPv4 (decimal / hex / dotted-hex) parses as a
    // hostname but resolves as an address — treated as an IP literal.
    "http://2130706433/",
    "http://0x7f000001/",
    "http://0x7f.0.0.1/",
    "http://0177.0.0.1/",
  ])("rejects numeric-obfuscated host: %s", (url) => {
    expect(() => assertSafeUrl(url)).toThrow(UnsafeUrlError);
  });

  test("boundary: 172.15.x and 172.32.x are outside the private block but still IP literals", () => {
    expect(() => assertSafeUrl("http://172.15.0.1/")).toThrow(UnsafeUrlError);
    expect(() => assertSafeUrl("http://172.32.0.1/")).toThrow(UnsafeUrlError);
  });

  test("error messages name the rejection class", () => {
    expect(() => assertSafeUrl("nope")).toThrow("Not a valid URL");
    expect(() => assertSafeUrl("ftp://x.example/")).toThrow("Blocked scheme: ftp:");
    expect(() => assertSafeUrl("http://localhost/")).toThrow("Blocked host");
    expect(() => assertSafeUrl("http://x.internal/")).toThrow(
      "Blocked internal hostname",
    );
    expect(() => assertSafeUrl("http://10.0.0.1/")).toThrow(
      "IP-literal hosts are not allowed",
    );
  });

  test.each([".internal", ".local", ".localhost", ".home.arpa"])(
    "suffix %s is blocked",
    (suffix) => {
      expect(() => assertSafeUrl(`https://svc${suffix}/x`)).toThrow(UnsafeUrlError);
    },
  );

  test("a trailing dot does not bypass the hostname checks", () => {
    expect(() => assertSafeUrl("http://localhost./")).toThrow(UnsafeUrlError);
  });

  test("hostnames that merely contain reserved words are fine", () => {
    expect(assertSafeUrl("https://localhost.example.com/").hostname).toBe(
      "localhost.example.com",
    );
    expect(assertSafeUrl("https://internal-tools.example.com/").hostname).toBe(
      "internal-tools.example.com",
    );
  });
});
