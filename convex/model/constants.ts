/**
 * Every limit, cap, timeout, and tuning knob in the backend lives here (Z11).
 * Nothing below may be inlined at a call site; behavior-parity values are
 * taken from the previous backend and must not drift without a spec change.
 */

// ── Model / gateway ─────────────────────────────────────────────────────────
// Bare model-id strings route through the Vercel AI Gateway automatically
// (authenticated via the AI_GATEWAY_API_KEY deployment env var).
export const MODEL = "google/gemini-3.1-flash-lite";

// ── Query caps ──────────────────────────────────────────────────────────────
/** Practical per-query cap so a very large library can't blow the read limit. */
export const LIST_CAP = 1000;
/** Full-text search result cap. */
export const SEARCH_CAP = 50;
/** listReadyItemsInternal clamps its `limit` argument to this. */
export const READY_ITEMS_MAX_LIMIT = 200;

// ── Similar-items lexical scorer ────────────────────────────────────────────
export const SIMILAR_CANDIDATES = 300;
export const SIMILAR_LIMIT = 10;
export const SIMILAR_MIN_SCORE = 3;
export const SIMILAR_TAG_SCORE = 3;
export const SIMILAR_TOKEN_SCORE = 1;
/** searchText tokens must be strictly longer than this to carry signal. */
export const SIMILAR_TOKEN_MIN_LENGTH = 3;

// ── Space previews (listSpaces) ─────────────────────────────────────────────
/** How many covers a space card shows. */
export const PREVIEW_COUNT = 3;
/** Z2: at most this many join rows are scanned looking for covers. */
export const PREVIEW_SCAN_LIMIT = 12;

// ── Membership fan-out ──────────────────────────────────────────────────────
/** Recommendation passes surface at most this many suggestions. */
export const MAX_RECOMMENDATIONS = 8;
/** Candidate pool offered to the recommendation prompt. */
export const RECOMMEND_CANDIDATES = 100;
/** Z4: acceptAllSuggestions flips at most this many rows in one transaction. */
export const ACCEPT_ALL_CAP = 50;

// ── Content sizes ───────────────────────────────────────────────────────────
/** How much extracted/note text the classifier prompt gets to see. */
export const MAX_CONTENT_CHARS = 8000;
/** How much of a link's page content lands in the classification prompt. */
export const PROMPT_PAGE_CONTENT_CHARS = 6000;
/** How much article body is stored on the item (well under the 1MB doc cap). */
export const MAX_STORED_CONTENT_CHARS = 100000;
/** How much of a note the product-query prompt gets to see. */
export const PRODUCT_QUERY_NOTE_CHARS = 2000;

// ── Intents ─────────────────────────────────────────────────────────────────
/** Cap on sanitized intents persisted per item. */
export const MAX_INTENTS = 5;
/** Cap on purpose-steered intents per membership row. */
export const MAX_STEER_INTENTS = 3;
export const INTENT_LABEL_MAX_CHARS = 40;

// ── Products ("Find links") ─────────────────────────────────────────────────
export const MAX_PRODUCTS = 5;
export const PRODUCT_TITLE_MAX_CHARS = 120;

// ── Fetching (Z7 hardened) ──────────────────────────────────────────────────
export const FETCH_TIMEOUT_MS = 15000;
export const IMAGE_FETCH_TIMEOUT_MS = 10000;
export const SERPAPI_TIMEOUT_MS = 20000;
/** Z7: page bodies are read at most this many bytes. */
export const FETCH_MAX_BYTES = 1024 * 1024;
/** Header bytes live at the front; 128KB covers even large EXIF blocks. */
export const IMAGE_HEADER_RANGE_BYTES = 131072;
export const FETCH_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

// ── Retry / backoff (Z6) ────────────────────────────────────────────────────
/** Transient failures are retried at most this many times (total tries = +1). */
export const MAX_PROCESSING_RETRIES = 2;
/** Backoff base: retry N is scheduled after N * this many ms. */
export const RETRY_BACKOFF_BASE_MS = 30000;

// ── Maintenance (Z8) ────────────────────────────────────────────────────────
/** Page size for cursor-paged maintenance passes. */
export const MAINTENANCE_PAGE_SIZE = 100;
