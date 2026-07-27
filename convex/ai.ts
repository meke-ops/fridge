"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx } from "./_generated/server";
import { internalAction } from "./_generated/server";
import {
  MAX_CONTENT_CHARS,
  MAX_PROCESSING_RETRIES,
  MAX_RECOMMENDATIONS,
  MAX_STEER_INTENTS,
  RECOMMEND_CANDIDATES,
  SERPAPI_TIMEOUT_MS,
} from "./model/constants";
import {
  backoffMs,
  classifyImage,
  classifyText,
  failureKindOf,
  productQueryFromImage,
  productQueryFromText,
  recommendItemNumbers,
  steerIntentsForPrompt,
} from "./model/ai/classify";
import { fetchPage, type PageData } from "./model/ai/extract";
import { readImageSize } from "./model/ai/imageSize";
import { sanitizeIntents } from "./model/ai/intents";
import { buildShoppingSearchUrl, parseShoppingResults } from "./model/ai/shopping";
import { logError, logEvent } from "./model/log";
import {
  buildImageClassifyText,
  buildLinkClassifyPrompt,
  buildNoteClassifyPrompt,
  buildProductQueryPrompt,
  buildRecommendPrompt,
  buildSteerPrompt,
  spacesPromptBlock,
  IMAGE_PRODUCT_QUERY_TEXT,
} from "./model/prompts";

/**
 * AI orchestration. Every function here is a thin conductor: content prep and
 * model calls live in model/ai/*, prompts in model/prompts.ts, persistence in
 * the items/spaces internal mutations. All internalActions — not
 * client-reachable, so no auth by design.
 */

export const processItem = internalAction({
  args: { itemId: v.id("items") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const started = Date.now();
    const item = await ctx.runQuery(internal.items.getItemInternal, {
      itemId: args.itemId,
    });
    // Z5: only a processing item may be classified — a duplicate schedule or
    // a retry racing a finished run becomes a no-op here.
    if (item === null || item.status !== "processing") {
      return null;
    }
    try {
      // Only dynamic spaces are visible to the classifier: matches become
      // pending suggestions. Non-dynamic spaces never hear from the pipeline.
      const allSpaces = await ctx.runQuery(internal.spaces.listSpacesInternal, {
        userId: item.userId,
      });
      const spaces = allSpaces.filter((s) => s.dynamic === true);
      const spacesBlock = spacesPromptBlock(spaces);

      let page: PageData | undefined;
      let result;
      if (item.type === "link") {
        if (!item.url) {
          throw new Error("Link item has no url");
        }
        page = await fetchPage(item.url, { fetchImpl: fetch });
        result = await classifyText(
          buildLinkClassifyPrompt({ url: item.url, spacesBlock, page }),
        );
      } else if (item.type === "image") {
        if (!item.storageId) {
          throw new Error("Image item has no storageId");
        }
        const imageUrl = await ctx.storage.getUrl(item.storageId);
        if (imageUrl === null) {
          throw new Error("Image file not found in storage");
        }
        result = await classifyImage(buildImageClassifyText(spacesBlock), imageUrl);
      } else {
        if (!item.note) {
          throw new Error("Note item has no text");
        }
        result = await classifyText(
          buildNoteClassifyPrompt(item.note.slice(0, MAX_CONTENT_CHARS), spacesBlock),
        );
      }

      // Map returned space names back to ids (case-insensitive, trimmed).
      const spaceIdByName = new Map(
        spaces.map((s) => [s.name.trim().toLowerCase(), s._id]),
      );
      const spaceIds: Id<"spaces">[] = [];
      for (const name of result.spaceNames) {
        const id = spaceIdByName.get(name.trim().toLowerCase());
        if (id !== undefined) {
          spaceIds.push(id);
        }
      }

      await ctx.runMutation(internal.items.finalizeItem, {
        itemId: args.itemId,
        title: result.title,
        description: result.description,
        tags: result.tags.map((t) => t.trim().toLowerCase()).filter(Boolean),
        content: item.type === "link" ? page?.content : undefined,
        siteName: item.type === "link" ? page?.siteName : undefined,
        heroImageUrl: item.type === "link" ? page?.heroImageUrl : undefined,
        // Links: the OG image's shape. Images/notes: preserve the ratio the
        // client captured on upload.
        aspectRatio:
          item.type === "link" ? page?.heroAspectRatio : item.aspectRatio,
        intents: sanitizeIntents(result.intents),
        status: "ready",
      });
      if (spaceIds.length > 0) {
        await ctx.runMutation(internal.items.setSpacesForItem, {
          itemId: args.itemId,
          spaceIds,
        });
      }

      // If the user filed this item straight into spaces while it was still
      // processing, run the purpose-steering pass now that it's classified.
      const savedSpaceIds = await ctx.runQuery(
        internal.spaces.listSavedSpaceIdsForItemInternal,
        { itemId: args.itemId },
      );
      for (const spaceId of savedSpaceIds) {
        await ctx.scheduler.runAfter(0, internal.ai.steerItemForSpace, {
          itemId: args.itemId,
          spaceId,
        });
      }
      logEvent({
        fn: "processItem",
        phase: "done",
        itemId: args.itemId,
        ms: Date.now() - started,
      });
    } catch (error) {
      const kind = failureKindOf(error);
      if (kind.transient) {
        const attempts = await ctx.runMutation(
          internal.items.markProcessingAttempt,
          { itemId: args.itemId },
        );
        if (attempts <= MAX_PROCESSING_RETRIES) {
          logError(
            { fn: "processItem", phase: "retry", itemId: args.itemId, attempt: attempts },
            error,
          );
          await ctx.scheduler.runAfter(
            backoffMs(attempts),
            internal.ai.processItem,
            { itemId: args.itemId },
          );
          return null;
        }
      }
      logError(
        { fn: "processItem", phase: "failed", itemId: args.itemId, reason: kind.reason },
        error,
      );
      await ctx.runMutation(internal.items.failItem, {
        itemId: args.itemId,
        reason: kind.reason,
      });
    }
    return null;
  },
});

/**
 * Recommend existing items for a space, off nothing but its title. Runs when
 * a space is created, and again whenever its dynamic toggle turns on. Writes
 * `suggested` rows only — the user decides what actually enters the space.
 * Failures are swallowed (with a structured log): a space without
 * suggestions is a working space.
 */
export const recommendForSpace = internalAction({
  args: { spaceId: v.id("spaces") },
  returns: v.null(),
  handler: async (ctx, args) => {
    try {
      const space = await ctx.runQuery(internal.spaces.getSpaceInternal, {
        spaceId: args.spaceId,
      });
      if (space === null) {
        return null;
      }
      const memberIds = new Set(
        await ctx.runQuery(internal.spaces.listMemberItemIdsInternal, {
          spaceId: args.spaceId,
        }),
      );
      const items = (
        await ctx.runQuery(internal.items.listReadyItemsInternal, {
          userId: space.userId,
          limit: RECOMMEND_CANDIDATES,
        })
      ).filter((item) => !memberIds.has(item._id));
      if (items.length === 0) {
        return null;
      }

      const numbers = await recommendItemNumbers(
        buildRecommendPrompt(space, items),
      );
      const itemIds: Id<"items">[] = [];
      for (const n of numbers) {
        if (Number.isInteger(n) && n >= 1 && n <= items.length) {
          itemIds.push(items[n - 1]!._id);
        }
        if (itemIds.length >= MAX_RECOMMENDATIONS) {
          break;
        }
      }
      if (itemIds.length > 0) {
        await ctx.runMutation(internal.items.suggestItemsForSpace, {
          spaceId: args.spaceId,
          itemIds,
        });
      }
    } catch (error) {
      logError({ fn: "recommendForSpace", phase: "failed", spaceId: args.spaceId }, error);
    }
    return null;
  },
});

/**
 * "Find links": identify the product (vision for images, text otherwise),
 * run one SerpAPI Google Shopping search, store the top real results.
 */
export const findProductLinks = internalAction({
  args: { itemId: v.id("items") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const fail = () =>
      ctx.runMutation(internal.items.setProductsInternal, {
        itemId: args.itemId,
        productsStatus: "failed",
      });
    try {
      const item = await ctx.runQuery(internal.items.getItemInternal, {
        itemId: args.itemId,
      });
      if (item === null) {
        return null;
      }
      const apiKey = process.env.SERPAPI_KEY;
      if (!apiKey) {
        logError({ fn: "findProductLinks", phase: "config", itemId: args.itemId },
          new Error("SERPAPI_KEY is not set"));
        await fail();
        return null;
      }

      let query: string;
      if (item.type === "image" && item.storageId) {
        const imageUrl = await ctx.storage.getUrl(item.storageId);
        if (imageUrl === null) {
          await fail();
          return null;
        }
        query = await productQueryFromImage(IMAGE_PRODUCT_QUERY_TEXT, imageUrl);
      } else {
        query = await productQueryFromText(buildProductQueryPrompt(item));
      }

      if (query === "") {
        // Not a product — an empty, successful result (the UI says so).
        await ctx.runMutation(internal.items.setProductsInternal, {
          itemId: args.itemId,
          products: [],
          productsStatus: "ready",
        });
        return null;
      }

      const response = await fetch(buildShoppingSearchUrl(query, apiKey), {
        signal: AbortSignal.timeout(SERPAPI_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`SerpAPI responded ${response.status}`);
      }
      const products = parseShoppingResults(await response.json());
      await ctx.runMutation(internal.items.setProductsInternal, {
        itemId: args.itemId,
        products,
        productsStatus: "ready",
      });
    } catch (error) {
      logError({ fn: "findProductLinks", phase: "failed", itemId: args.itemId }, error);
      await fail();
    }
    return null;
  },
});

/**
 * Phase-2 purpose steering: the space's title steers a light enrich pass
 * whose intents land on that one membership row.
 */
async function steerOne(
  ctx: ActionCtx,
  itemId: Id<"items">,
  spaceId: Id<"spaces">,
): Promise<void> {
  try {
    const [item, space] = await Promise.all([
      ctx.runQuery(internal.items.getItemInternal, { itemId }),
      ctx.runQuery(internal.spaces.getSpaceInternal, { spaceId }),
    ]);
    if (item === null || space === null || item.status !== "ready") {
      return;
    }
    const raw = await steerIntentsForPrompt(buildSteerPrompt(space.name, item));
    const intents = sanitizeIntents(raw).slice(0, MAX_STEER_INTENTS);
    if (intents.length > 0) {
      await ctx.runMutation(internal.spaces.setMembershipIntentsInternal, {
        itemId,
        spaceId,
        intents,
      });
    }
  } catch (error) {
    logError({ fn: "steerItemForSpace", phase: "failed", itemId, spaceId }, error);
  }
}

export const steerItemForSpace = internalAction({
  args: { itemId: v.id("items"), spaceId: v.id("spaces") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await steerOne(ctx, args.itemId, args.spaceId);
    return null;
  },
});

/** Z4: acceptAllSuggestions hands its whole batch to this one action. */
export const steerItemsForSpace = internalAction({
  args: { spaceId: v.id("spaces"), itemIds: v.array(v.id("items")) },
  returns: v.null(),
  handler: async (ctx, args) => {
    for (const itemId of args.itemIds) {
      await steerOne(ctx, itemId, args.spaceId);
    }
    return null;
  },
});

/** Z8: cursor-paged maintenance backfill for missing image aspect ratios. */
export const backfillImageAspectRatios = internalAction({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.object({
    scanned: v.number(),
    updated: v.number(),
    continueCursor: v.union(v.string(), v.null()),
  }),
  handler: async (
    ctx,
    args,
  ): Promise<{ scanned: number; updated: number; continueCursor: string | null }> => {
    // Explicit annotation: same-file internal references otherwise send
    // TypeScript inference into a cycle (TS7022) that degrades the whole
    // generated api type.
    const result: {
      page: { _id: Id<"items">; storageId: Id<"_storage"> }[];
      isDone: boolean;
      continueCursor: string;
    } = await ctx.runQuery(internal.items.listImagesNeedingRatioInternal, {
      cursor: args.cursor ?? null,
    });
    let updated = 0;
    for (const target of result.page) {
      const blob = await ctx.storage.get(target.storageId);
      if (blob === null) {
        continue;
      }
      const size = readImageSize(new Uint8Array(await blob.arrayBuffer()));
      if (size && size.width > 0 && size.height > 0) {
        await ctx.runMutation(internal.items.setAspectRatioInternal, {
          itemId: target._id,
          aspectRatio: size.width / size.height,
        });
        updated++;
      }
    }
    return {
      scanned: result.page.length,
      updated,
      continueCursor: result.isDone ? null : result.continueCursor,
    };
  },
});
