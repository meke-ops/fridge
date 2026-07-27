import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import {
  FETCH_MAX_BYTES,
  FETCH_TIMEOUT_MS,
  FETCH_USER_AGENT,
  IMAGE_FETCH_TIMEOUT_MS,
  IMAGE_HEADER_RANGE_BYTES,
  MAX_STORED_CONTENT_CHARS,
} from "../constants";
import { readImageSize } from "./imageSize";
import { assertSafeUrl } from "./ssrf";

/**
 * Fetching + extraction for saved links. Pure with respect to the network:
 * the fetch implementation is a dependency, so every path is testable with
 * stubs. Z7 hardening lives here — SSRF vetting on the first URL and every
 * redirect hop, an HTML-only content-type gate, and a hard byte cap on how
 * much body is read.
 */

export class PageFetchError extends Error {
  /** Z6: transient failures may be retried; permanent ones fail the item. */
  readonly transient: boolean;

  constructor(message: string, transient: boolean) {
    super(message);
    this.name = "PageFetchError";
    this.transient = transient;
  }
}

export type PageData = {
  title?: string;
  description?: string;
  heroImageUrl?: string;
  heroAspectRatio?: number;
  siteName?: string;
  content?: string;
};

export type FetchDeps = { fetchImpl: typeof fetch };

const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

// ── Entity decoding ─────────────────────────────────────────────────────────

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
};

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCodePoint(n) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => {
      const n = parseInt(code, 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : "";
    })
    .replace(/&(#?\w+);/g, (match, name: string) => {
      if (name === "#39") {
        return "'";
      }
      return NAMED_ENTITIES[name] ?? match;
    });
}

// ── Metadata ────────────────────────────────────────────────────────────────

/** Find a meta tag's content by property/name, tolerant of attribute order. */
function extractMetaContent(html: string, key: string): string | undefined {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(
      `<meta[^>]*(?:property|name)\\s*=\\s*["']${escaped}["'][^>]*content\\s*=\\s*["']([^"']*)["']`,
      "i",
    ),
    new RegExp(
      `<meta[^>]*content\\s*=\\s*["']([^"']*)["'][^>]*(?:property|name)\\s*=\\s*["']${escaped}["']`,
      "i",
    ),
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1] && match[1].trim() !== "") {
      return decodeEntities(match[1].trim());
    }
  }
  return undefined;
}

function extractTitle(html: string): string | undefined {
  const ogTitle = extractMetaContent(html, "og:title");
  if (ogTitle) {
    return ogTitle;
  }
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (match?.[1]) {
    const title = decodeEntities(match[1]).replace(/\s+/g, " ").trim();
    if (title !== "") {
      return title;
    }
  }
  return undefined;
}

// ── Body → text ─────────────────────────────────────────────────────────────

function htmlToText(html: string): string {
  let text = html
    .replace(
      /<\/(p|div|section|h[1-6]|li|blockquote|tr|figcaption|pre)>/gi,
      "\n\n",
    )
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, " ");
  text = decodeEntities(text);
  return text
    .split(/\n{2,}/)
    .map((para) => para.replace(/[ \t]+/g, " ").replace(/\n/g, " ").trim())
    .filter((para) => para !== "")
    .join("\n\n")
    .slice(0, MAX_STORED_CONTENT_CHARS);
}

/** Remove whole elements (tag + content) for the given tag names. */
function stripElements(html: string, tags: string[]): string {
  let out = html;
  for (const tag of tags) {
    out = out.replace(new RegExp(`<${tag}[\\s\\S]*?<\\/${tag}>`, "gi"), " ");
  }
  return out;
}

/**
 * Fallback extractor for markup Readability can't handle: scope to the most
 * article-like region, drop chrome elements, strip tags. Leaks page chrome on
 * many sites — which is exactly why Readability is preferred.
 */
function extractBodyTextRegex(html: string): string {
  const scope =
    html.match(/<article[\s\S]*?<\/article>/i)?.[0] ??
    html.match(/<main[\s\S]*?<\/main>/i)?.[0] ??
    html.match(/<body[\s\S]*<\/body>/i)?.[0] ??
    html;
  const cleaned = stripElements(scope, [
    "script",
    "style",
    "noscript",
    "svg",
    "nav",
    "header",
    "footer",
    "aside",
    "form",
    "iframe",
    "template",
  ]).replace(/<!--[\s\S]*?-->/g, " ");
  return htmlToText(cleaned);
}

/**
 * Extract the readable article body. Mozilla Readability isolates the real
 * article by text density, discarding nav/ads/boilerplate; its cleaned HTML
 * runs through htmlToText for the paragraph-separated plain text the client
 * renders. Falls back to the regex extractor when it finds nothing.
 */
function extractBodyText(html: string, url: string): string {
  try {
    const { document } = parseHTML(html);
    try {
      const base = document.createElement("base");
      base.setAttribute("href", url);
      document.head?.appendChild(base);
    } catch {
      // Non-fatal — Readability parses without a <base>.
    }
    const article = new Readability(document).parse();
    if (article?.content) {
      const text = htmlToText(article.content);
      if (text.trim() !== "") {
        return text;
      }
    }
  } catch {
    // Fall through to the regex extractor.
  }
  return extractBodyTextRegex(html);
}

// ── Fetching ────────────────────────────────────────────────────────────────

function toPageFetchError(error: unknown): never {
  if (error instanceof PageFetchError) {
    throw error;
  }
  // SSRF violations keep their own type — callers treat them as permanent.
  if (error instanceof Error && error.name === "UnsafeUrlError") {
    throw error;
  }
  // Anything else at this layer is network-shaped: timeout, abort, DNS,
  // connection reset. All worth one more try.
  const message = error instanceof Error ? error.message : String(error);
  throw new PageFetchError(message, true);
}

function statusToError(status: number): PageFetchError {
  const transient = status === 429 || status >= 500;
  return new PageFetchError(`Fetch failed with status ${status}`, transient);
}

/** Follow redirects manually so every hop passes the SSRF gate (Z7). */
async function fetchWithRedirects(
  rawUrl: string,
  deps: FetchDeps,
  headers: Record<string, string>,
  timeoutMs: number,
): Promise<{ response: Response; finalUrl: string }> {
  let url = assertSafeUrl(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let response: Response;
    try {
      response = await deps.fetchImpl(url.toString(), {
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
        headers,
      });
    } catch (error) {
      toPageFetchError(error);
    }
    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get("location");
      if (!location) {
        throw new PageFetchError("Redirect without location", false);
      }
      url = assertSafeUrl(new URL(location, url).toString());
      continue;
    }
    return { response, finalUrl: response.url || url.toString() };
  }
  throw new PageFetchError("Too many redirects", false);
}

/** Read at most `maxBytes` of a response body (Z7). */
async function readBodyCapped(
  response: Response,
  maxBytes: number,
): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) {
    return "";
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    const remaining = maxBytes - total;
    const chunk = value.length > remaining ? value.slice(0, remaining) : value;
    chunks.push(chunk);
    total += chunk.length;
  }
  await reader.cancel().catch(() => {});
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder("utf-8").decode(merged);
}

/** Fetch just enough of an image to read its width/height ratio. Best-effort. */
export async function fetchImageAspectRatio(
  imageUrl: string,
  deps: FetchDeps,
): Promise<number | undefined> {
  try {
    const url = assertSafeUrl(imageUrl);
    const response = await deps.fetchImpl(url.toString(), {
      redirect: "follow",
      signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent": FETCH_USER_AGENT,
        Range: `bytes=0-${IMAGE_HEADER_RANGE_BYTES - 1}`,
      },
    });
    if (!response.ok && response.status !== 206) {
      return undefined;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const size = readImageSize(bytes);
    if (size && size.width > 0 && size.height > 0) {
      return size.width / size.height;
    }
  } catch {
    // A missing ratio just falls back to a sensible client-side default.
  }
  return undefined;
}

export async function fetchPage(
  rawUrl: string,
  deps: FetchDeps,
): Promise<PageData> {
  const { response, finalUrl } = await fetchWithRedirects(
    rawUrl,
    deps,
    {
      "User-Agent": FETCH_USER_AGENT,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
    },
    FETCH_TIMEOUT_MS,
  );
  if (!response.ok) {
    throw statusToError(response.status);
  }

  const hostSiteName = (() => {
    try {
      return new URL(finalUrl).hostname.replace(/^www\./, "");
    } catch {
      return undefined;
    }
  })();

  // Z7: only HTML bodies are parsed. Anything else (a PDF, an image, JSON)
  // yields bare hostname metadata and no content.
  const contentType = response.headers.get("content-type") ?? "";
  if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
    await response.body?.cancel().catch(() => {});
    return { siteName: hostSiteName };
  }

  const html = await readBodyCapped(response, FETCH_MAX_BYTES);

  const title = extractTitle(html);
  const description =
    extractMetaContent(html, "og:description") ??
    extractMetaContent(html, "description");

  let heroImageUrl =
    extractMetaContent(html, "og:image") ??
    extractMetaContent(html, "og:image:url") ??
    extractMetaContent(html, "twitter:image");
  if (heroImageUrl) {
    try {
      heroImageUrl = new URL(heroImageUrl, finalUrl).toString();
    } catch {
      heroImageUrl = undefined;
    }
  }

  // Prefer the dimensions the page declares; only fall back to reading the
  // image file's header bytes when they're absent.
  let heroAspectRatio: number | undefined;
  if (heroImageUrl) {
    const ogWidth = Number(extractMetaContent(html, "og:image:width"));
    const ogHeight = Number(extractMetaContent(html, "og:image:height"));
    if (
      Number.isFinite(ogWidth) &&
      Number.isFinite(ogHeight) &&
      ogWidth > 0 &&
      ogHeight > 0
    ) {
      heroAspectRatio = ogWidth / ogHeight;
    } else {
      heroAspectRatio = await fetchImageAspectRatio(heroImageUrl, deps);
    }
  }

  const siteName = extractMetaContent(html, "og:site_name") ?? hostSiteName;
  const content = extractBodyText(html, finalUrl);

  return {
    title,
    description,
    heroImageUrl,
    heroAspectRatio,
    siteName,
    content: content !== "" ? content : undefined,
  };
}
