import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// The closed set of pressable-action kinds the AI may attach to an item or a
// membership. Anything outside this union can never reach the DB.
const intentValidator = v.object({
  kind: v.union(
    v.literal("open_url"),
    v.literal("copy"),
    v.literal("web_search"),
    v.literal("open_maps"),
    v.literal("call"),
    v.literal("email"),
    v.literal("message"),
    v.literal("add_event"),
  ),
  label: v.string(),
  value: v.string(),
});

export default defineSchema({
  items: defineTable({
    userId: v.string(),
    type: v.union(v.literal("image"), v.literal("link"), v.literal("note")),
    status: v.union(
      v.literal("processing"),
      v.literal("ready"),
      v.literal("failed"),
    ),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    url: v.optional(v.string()),
    storageId: v.optional(v.id("_storage")),
    aspectRatio: v.optional(v.number()),
    capturedAt: v.optional(v.number()),
    // Where the photo was taken (signed decimal degrees, from EXIF GPS on
    // import). Always set together; absent for images without location data.
    latitude: v.optional(v.number()),
    longitude: v.optional(v.number()),
    isSticker: v.optional(v.boolean()),
    tags: v.array(v.string()),
    content: v.optional(v.string()),
    siteName: v.optional(v.string()),
    heroImageUrl: v.optional(v.string()),
    note: v.optional(v.string()),
    intents: v.optional(v.array(intentValidator)),
    // Real product results from the user-triggered "Find links" pass
    // (SerpAPI Google Shopping). `productsStatus` tracks the in-flight action
    // so the button can show progress; absent = never searched.
    products: v.optional(
      v.array(
        v.object({
          title: v.string(),
          url: v.string(),
          price: v.optional(v.string()),
          merchant: v.optional(v.string()),
          thumbnailUrl: v.optional(v.string()),
        }),
      ),
    ),
    productsStatus: v.optional(
      v.union(v.literal("searching"), v.literal("ready"), v.literal("failed")),
    ),
    searchText: v.string(),
    // How many times the pipeline has attempted to process this item.
    // Transient failures reschedule with backoff until the retry cap.
    processingAttempts: v.optional(v.number()),
    // Why the item ended up `failed` — lets the client distinguish "the page
    // couldn't be fetched" from "the classifier broke".
    failureReason: v.optional(
      v.union(v.literal("fetch"), v.literal("ai"), v.literal("internal")),
    ),
  })
    .index("by_user", ["userId"])
    .searchIndex("search_text", {
      searchField: "searchText",
      filterFields: ["userId"],
    }),

  spaces: defineTable({
    userId: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    // Dynamic = the pipeline keeps suggesting new saves into this space.
    // Absent means false.
    dynamic: v.optional(v.boolean()),
    // Denormalized membership counters, kept transactionally in sync by every
    // membership write path. listSpaces reads these instead of scanning joins.
    savedCount: v.number(),
    suggestedCount: v.number(),
  }).index("by_user", ["userId"]),

  spaceItems: defineTable({
    userId: v.string(),
    spaceId: v.id("spaces"),
    itemId: v.id("items"),
    // The membership state machine. The AI may only ever write `suggested`
    // rows and only ever touch `suggested` rows; `saved` and `dismissed` are
    // user-owned, so the pipeline can never clobber a user decision.
    // Absent reads as "saved" (see model/memberships.effectiveStatus).
    status: v.optional(
      v.union(
        v.literal("suggested"),
        v.literal("saved"),
        v.literal("dismissed"),
      ),
    ),
    // Purpose-steered actions scoped to THIS space's membership. Mirrors
    // items.intents.
    intents: v.optional(v.array(intentValidator)),
  })
    // Single-membership reads: exactly one row may exist per (item, space).
    .index("by_item_space", ["itemId", "spaceId"])
    .index("by_space", ["spaceId"])
    .index("by_item", ["itemId"]),
});
