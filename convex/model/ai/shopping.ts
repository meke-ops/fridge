import { MAX_PRODUCTS, PRODUCT_TITLE_MAX_CHARS } from "../constants";

/**
 * SerpAPI Google Shopping: request URL construction and defensive parsing of
 * the response payload. The payload shape is entirely third-party — nothing
 * here assumes it holds.
 */

export type Product = {
  title: string;
  url: string;
  price?: string;
  merchant?: string;
  thumbnailUrl?: string;
};

export function buildShoppingSearchUrl(query: string, apiKey: string): string {
  const url = new URL("https://serpapi.com/search.json");
  url.searchParams.set("engine", "google_shopping");
  url.searchParams.set("gl", "us");
  url.searchParams.set("hl", "en");
  url.searchParams.set("q", query);
  url.searchParams.set("api_key", apiKey);
  return url.toString();
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** Pull the fields we render out of SerpAPI's google_shopping response. */
export function parseShoppingResults(payload: unknown): Product[] {
  if (typeof payload !== "object" || payload === null) {
    return [];
  }
  const results = (payload as { shopping_results?: unknown }).shopping_results;
  if (!Array.isArray(results)) {
    return [];
  }
  const products: Product[] = [];
  for (const raw of results) {
    if (typeof raw !== "object" || raw === null) {
      continue;
    }
    const entry = raw as Record<string, unknown>;
    const title = asString(entry.title)?.trim() ?? "";
    const url = asString(entry.product_link) ?? asString(entry.link) ?? "";
    if (title === "" || !/^https?:\/\//i.test(url)) {
      continue;
    }
    const price = asString(entry.price);
    const merchant = asString(entry.source);
    const thumbnailUrl = asString(entry.thumbnail);
    products.push({
      title: title.slice(0, PRODUCT_TITLE_MAX_CHARS),
      url,
      ...(price !== undefined ? { price } : {}),
      ...(merchant !== undefined ? { merchant } : {}),
      ...(thumbnailUrl !== undefined ? { thumbnailUrl } : {}),
    });
    if (products.length >= MAX_PRODUCTS) {
      break;
    }
  }
  return products;
}
