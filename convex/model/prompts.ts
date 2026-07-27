import { z } from "zod";
import {
  MAX_CONTENT_CHARS,
  MAX_RECOMMENDATIONS,
  PRODUCT_QUERY_NOTE_CHARS,
  PROMPT_PAGE_CONTENT_CHARS,
} from "./constants";
import { INTENT_KINDS } from "./ai/intents";

/**
 * Every prompt template and every structured-output schema, in one place
 * (Z11). The orchestration actions in convex/ai.ts consume these; nothing
 * prompt-shaped may be inlined there.
 */

export const SYSTEM_PROMPT =
  "You are the classifier for Fridge, a save-it-for-later app. Titles must be short and " +
  "punchy — like a label on a folder, not a headline. Aim for 2-4 words, never a full " +
  "sentence, and never end with a period.";

/** Appended to every classification prompt: the intent catalog and its rules. */
export const INTENTS_PROMPT_BLOCK = [
  "Also propose up to 5 useful actions ('intents') the user could take on this item. Only include ones that clearly apply — an empty list is fine, and do not pad. Each intent has a kind, a short label (1-3 words, no trailing punctuation), and a value (the payload). Available kinds:",
  "- open_url: open a link, or deep-link into a native app (a social post, video, profile, product page). value must be a full https:// URL. For a social post in a screenshot, if you can clearly read the @handle, link to that profile (e.g. https://x.com/HANDLE) — NEVER invent a post/status id you cannot actually see. If the saved item already has a URL pointing at a specific post, use that exact URL.",
  "- copy: copy a short, specific string to the clipboard (an address, code, wallet/handle, quoted line). Put the exact text in value.",
  "- web_search: search the web. value is the query.",
  "- open_maps: open a place in maps. value is a place name or address.",
  "- call: call a phone number. value is the phone number.",
  "- message: text a phone number. value is the phone number.",
  "- email: email someone. value is the email address.",
  "- add_event: add a calendar event. value is the event title.",
  "Give each a concrete label like 'Open in X', 'Copy address', 'Call', or 'Add to calendar'.",
].join("\n");

// ── Structured-output schemas ───────────────────────────────────────────────

export const intentSchema = z.object({
  kind: z
    .enum(INTENT_KINDS)
    .describe(
      "The action type. open_url: open a link / deep-link into a native app via an https URL. copy: copy exact text. web_search: search a term. open_maps: open a place. call/message: a phone number. email: an email address. add_event: add a calendar event.",
    ),
  label: z
    .string()
    .describe(
      "Short button text, 1-3 words, e.g. 'Open in X', 'Copy address', 'Call'. No trailing punctuation.",
    ),
  value: z
    .string()
    .describe(
      "The payload. open_url: a real https:// URL you can actually see (never a guessed id). copy: the exact text. web_search: the query. open_maps: place/address. call/message: phone number. email: email address. add_event: event title.",
    ),
});

export const itemAnalysisSchema = z.object({
  title: z
    .string()
    .describe(
      "A very short title, ideally 2-4 words and never more than ~6. No trailing punctuation, no full sentences.",
    ),
  description: z
    .string()
    .describe("A 1-2 sentence summary of what this item is"),
  tags: z.array(z.string()).describe("4-8 lowercase tags, each one or two words"),
  spaceNames: z
    .array(z.string())
    .describe(
      "The names of the provided spaces this item clearly belongs to; empty if none match",
    ),
  intents: z
    .array(intentSchema)
    .describe(
      "0-5 pressable actions that would be genuinely useful for this item. Empty if none clearly apply; do not pad.",
    ),
});

export type ItemAnalysis = z.infer<typeof itemAnalysisSchema>;

export const recommendSchema = z.object({
  itemNumbers: z
    .array(z.number().int())
    .describe(
      "The numbers of the items that clearly belong in this space; empty if none",
    ),
});

export const productQuerySchema = z.object({
  query: z
    .string()
    .describe(
      "A concise shopping search query for the primary product: brand (if identifiable) + product type + distinguishing attributes, e.g. 'west elm leather sofa cognac'. Empty string if there is no identifiable product.",
    ),
});

export const steerSchema = z.object({
  intents: z
    .array(intentSchema)
    .describe(
      "0-3 actions that serve the space's purpose for this item. Empty if none genuinely apply; do not pad.",
    ),
});

// ── Prompt builders ─────────────────────────────────────────────────────────

export function spacesPromptBlock(
  spaces: { name: string; description?: string }[],
): string {
  if (spaces.length === 0) {
    return "The user has no spaces yet, so spaceNames must be an empty array.";
  }
  const lines = spaces
    .map((s) => `- "${s.name}"${s.description ? `: ${s.description}` : ""}`)
    .join("\n");
  return `The user organizes items into spaces. Candidate spaces:\n${lines}\n\nIn spaceNames, include only the exact names of spaces this item CLEARLY belongs to. Only include confident matches. If none clearly match, return an empty array.`;
}

export function buildLinkClassifyPrompt(input: {
  url: string;
  spacesBlock: string;
  page: {
    title?: string;
    siteName?: string;
    description?: string;
    content?: string;
  };
}): string {
  const { url, spacesBlock, page } = input;
  return [
    "You are helping organize a save-it-for-later app. Analyze this saved web page and produce a title, a 1-2 sentence description, 4-8 lowercase tags (one or two words each), and matching space names.",
    spacesBlock,
    `URL: ${url}`,
    page.title ? `Page title: ${page.title}` : "",
    page.siteName ? `Site: ${page.siteName}` : "",
    page.description ? `Meta description: ${page.description}` : "",
    page.content
      ? `Page content:\n${page.content.slice(0, PROMPT_PAGE_CONTENT_CHARS)}`
      : "No page content could be extracted.",
    INTENTS_PROMPT_BLOCK,
  ]
    .filter((line) => line !== "")
    .join("\n\n");
}

export function buildImageClassifyText(spacesBlock: string): string {
  return [
    "You are helping organize a save-it-for-later app. Analyze this saved image and produce a short evocative title, a 1-2 sentence description of what it shows, 4-8 lowercase tags (one or two words each), and matching space names.",
    spacesBlock,
    INTENTS_PROMPT_BLOCK,
  ].join("\n\n");
}

export function buildNoteClassifyPrompt(
  note: string,
  spacesBlock: string,
): string {
  return [
    "You are helping organize a save-it-for-later app. Analyze this saved note and produce a short evocative title, a 1-2 sentence description, 4-8 lowercase tags (one or two words each), and matching space names.",
    spacesBlock,
    `Note:\n${note.slice(0, MAX_CONTENT_CHARS)}`,
    INTENTS_PROMPT_BLOCK,
  ].join("\n\n");
}

export function buildRecommendPrompt(
  space: { name: string; description?: string },
  items: { title?: string; description?: string; tags: string[] }[],
): string {
  const itemLines = items
    .map((item, i) => {
      const parts = [
        item.title ?? "(untitled)",
        item.description ?? "",
        item.tags.length > 0 ? `tags: ${item.tags.join(", ")}` : "",
      ].filter((p) => p !== "");
      return `${i + 1}. ${parts.join(" — ")}`;
    })
    .join("\n");
  return [
    "You are helping organize a save-it-for-later app. The user just created a space (a themed collection) and Fridge recommends a few existing saves for it — the user decides which to keep.",
    `Space name: "${space.name}"${space.description ? `\nSpace description: ${space.description}` : ""}`,
    `Below is a numbered list of the user's saved items. Return the numbers of a handful of items that CLEARLY belong in this space — quality over quantity, high-confidence picks only, at most ${MAX_RECOMMENDATIONS}. If nothing clearly fits, return an empty array.`,
    itemLines,
  ].join("\n\n");
}

export const IMAGE_PRODUCT_QUERY_TEXT =
  "Identify the primary product shown in this image and produce a shopping search query for it. If nothing in the image is a purchasable product, return an empty query.";

export function buildProductQueryPrompt(item: {
  title?: string;
  description?: string;
  tags: string[];
  url?: string;
  note?: string;
}): string {
  return [
    "Identify the primary purchasable product described by this saved item and produce a shopping search query for it. If it does not describe a product, return an empty query.",
    `Title: ${item.title ?? "(untitled)"}`,
    item.description ? `Description: ${item.description}` : "",
    item.tags.length > 0 ? `Tags: ${item.tags.join(", ")}` : "",
    item.url ? `URL: ${item.url}` : "",
    item.note ? `Note: ${item.note.slice(0, PRODUCT_QUERY_NOTE_CHARS)}` : "",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

export function buildSteerPrompt(
  spaceName: string,
  item: { title?: string; description?: string; tags: string[]; url?: string },
): string {
  return [
    `You are helping a save-it-for-later app. The user filed a saved item into their space "${spaceName}" — treat that title as a statement of purpose and propose up to 3 actions ('intents') that serve it for this specific item.`,
    [
      `Item title: ${item.title ?? "(untitled)"}`,
      item.description ? `Description: ${item.description}` : "",
      item.tags.length > 0 ? `Tags: ${item.tags.join(", ")}` : "",
      item.url ? `URL: ${item.url}` : "",
    ]
      .filter((line) => line !== "")
      .join("\n"),
    INTENTS_PROMPT_BLOCK,
    "Steering by space purpose:",
    "- Shopping/wishlist space: identify the product and include an open_url intent to a Google Shopping search, https://www.google.com/search?tbm=shop&q=PRODUCT+QUERY, labeled like 'Shop this'.",
    "- Travel space: prefer open_maps for places and open_url for official/booking pages you can actually see.",
    "- Recipes/cooking space: a web_search for the dish or an open_url to the recipe.",
    "Only propose intents that genuinely serve this space's purpose — the item's general actions already exist elsewhere. An empty list is fine.",
  ].join("\n\n");
}
