import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import {
  SIMILAR_LIMIT,
  SIMILAR_MIN_SCORE,
  SIMILAR_TAG_SCORE,
  SIMILAR_TOKEN_MIN_LENGTH,
  SIMILAR_TOKEN_SCORE,
} from "./constants";
import { deleteMembershipRow, upsertMembership } from "./memberships";

/**
 * Pure item logic: search-text denormalization, input validation, and the
 * similar-items lexical scorer. Nothing here touches ctx — the Convex shells
 * in convex/items.ts call in.
 */

/**
 * The denormalized haystack behind the full-text index. Intents are actions,
 * not descriptive text — deliberately not an input, so labels like "Open in X"
 * can never skew search relevance.
 */
export function buildSearchText(parts: {
  title?: string;
  description?: string;
  tags: string[];
  siteName?: string;
}): string {
  return [parts.title, parts.description, ...parts.tags, parts.siteName]
    .filter((p): p is string => typeof p === "string" && p.length > 0)
    .join(" ")
    .toLowerCase();
}

/** Bare domains get https:// so the fetcher and the client agree on a URL. */
export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function validateAspectRatio(aspectRatio: number | undefined): void {
  if (
    aspectRatio !== undefined &&
    (!Number.isFinite(aspectRatio) || aspectRatio <= 0)
  ) {
    throw new Error("Invalid aspectRatio");
  }
}

/** Location is all-or-nothing: a lone latitude can't be plotted. */
export function validateLocation(
  latitude: number | undefined,
  longitude: number | undefined,
): void {
  if (latitude === undefined && longitude === undefined) {
    return;
  }
  if (
    latitude === undefined ||
    longitude === undefined ||
    !Number.isFinite(latitude) ||
    Math.abs(latitude) > 90 ||
    !Number.isFinite(longitude) ||
    Math.abs(longitude) > 180
  ) {
    throw new Error("Invalid location");
  }
}

/** Resolve the signed storage URL the client renders (null for storage-less items). */
export async function enrichItem(
  ctx: QueryCtx,
  item: Doc<"items">,
): Promise<Doc<"items"> & { imageUrl: string | null }> {
  const imageUrl = item.storageId
    ? await ctx.storage.getUrl(item.storageId)
    : null;
  return { ...item, imageUrl };
}

/**
 * The one insert path shared by the create* trio: a `processing` row, an
 * optional immediate `saved` membership (the user's own act, never subject to
 * AI review), and the pipeline kick-off.
 */
export async function insertProcessingItem(
  ctx: MutationCtx,
  userId: string,
  fields: Partial<Doc<"items">> & { type: Doc<"items">["type"] },
  spaceId: Id<"spaces"> | undefined,
): Promise<Id<"items">> {
  const itemId = await ctx.db.insert("items", {
    ...fields,
    userId,
    status: "processing",
    tags: [],
    searchText: "",
  });
  if (spaceId !== undefined) {
    const space = await ctx.db.get(spaceId);
    if (space === null || space.userId !== userId) {
      throw new Error("Space not found");
    }
    await upsertMembership(ctx, { userId, itemId, spaceId, status: "saved" });
  }
  await ctx.scheduler.runAfter(0, internal.ai.processItem, { itemId });
  return itemId;
}

/** Delete an item with its joins (counter-safe), storage blob, and row. */
export async function deleteItemCascade(
  ctx: MutationCtx,
  item: Doc<"items">,
): Promise<void> {
  const joins = await ctx.db
    .query("spaceItems")
    .withIndex("by_item", (q) => q.eq("itemId", item._id))
    .collect();
  for (const join of joins) {
    await deleteMembershipRow(ctx, join);
  }
  if (item.storageId) {
    await ctx.storage.delete(item.storageId);
  }
  await ctx.db.delete(item._id);
}

// ── Similar items (v0: lexical overlap — a vector index replaces this) ──────

type SimilarityDoc = {
  _id: string;
  status: string;
  tags: string[];
  searchText: string;
};

function searchTokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length > SIMILAR_TOKEN_MIN_LENGTH),
  );
}

/**
 * Rank candidates by lexical overlap with the subject: shared tags carry most
 * of the signal (they're the classifier's own summary), shared long searchText
 * tokens catch the rest. Below-threshold candidates, the subject itself, and
 * anything not `ready` are dropped; the result is the top slice by score.
 */
export function rankSimilar<T extends SimilarityDoc>(
  subject: T,
  candidates: T[],
): T[] {
  const tags = new Set(subject.tags);
  const tokens = searchTokens(subject.searchText);
  if (tags.size === 0 && tokens.size === 0) {
    return [];
  }
  const scored: { candidate: T; score: number }[] = [];
  for (const candidate of candidates) {
    if (candidate._id === subject._id || candidate.status !== "ready") {
      continue;
    }
    let score = 0;
    for (const tag of candidate.tags) {
      if (tags.has(tag)) {
        score += SIMILAR_TAG_SCORE;
      }
    }
    for (const token of searchTokens(candidate.searchText)) {
      if (tokens.has(token)) {
        score += SIMILAR_TOKEN_SCORE;
      }
    }
    if (score >= SIMILAR_MIN_SCORE) {
      scored.push({ candidate, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, SIMILAR_LIMIT).map(({ candidate }) => candidate);
}
