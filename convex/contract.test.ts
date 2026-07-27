import { describe, expect, test } from "vitest";
import { v, type Validator } from "convex/values";
import * as itemsModule from "./items";
import * as spacesModule from "./spaces";
import schema from "./schema";

/**
 * S4 — API contract tests.
 *
 * Expected values below are hand-written literals taken from the previous
 * backend (reference/backend/convex) and the rewrite spec §2 — they are an
 * independent source of truth, never derived from the code under test.
 *
 * Function-surface expectations (args/returns of every public function) are
 * added phase by phase as the functions land; the schema contract lands first
 * because every later phase builds on it.
 */

type ExportedIndex = { indexDescriptor: string; fields: string[] };

function exportedTable(name: string): {
  indexes: ExportedIndex[];
  searchIndexes: { indexDescriptor: string }[];
} {
  // `export()` is how the CLI serializes a schema; it exists at runtime but
  // is not part of SchemaDefinition's public type surface.
  const { tables } = JSON.parse(
    (schema as unknown as { export(): string }).export(),
  );
  const table = tables.find(
    (t: { tableName: string }) => t.tableName === name,
  );
  if (!table) {
    throw new Error(`table ${name} missing from schema`);
  }
  return table;
}

// ── Function-surface contract (spec §0.1) ───────────────────────────────────
// Expected validators below are hand-transcribed from the OLD backend
// (reference/backend/convex/items.ts and spaces.ts). Additions relative to
// the old surface are deliberate and additive only:
//   - items gain optional processingAttempts/failureReason (Z6)
//   - spaces gain savedCount/suggestedCount (Z2)
//   - listItemsPaginated is new (Z3)

const expIntentKind = v.union(
  v.literal("open_url"), v.literal("copy"), v.literal("web_search"),
  v.literal("open_maps"), v.literal("call"), v.literal("email"),
  v.literal("message"), v.literal("add_event"),
);
const expIntent = v.object({ kind: expIntentKind, label: v.string(), value: v.string() });
const expProduct = v.object({
  title: v.string(),
  url: v.string(),
  price: v.optional(v.string()),
  merchant: v.optional(v.string()),
  thumbnailUrl: v.optional(v.string()),
});
const expProductsStatus = v.union(
  v.literal("searching"), v.literal("ready"), v.literal("failed"),
);
const expItemFields = {
  _id: v.id("items"),
  _creationTime: v.number(),
  userId: v.string(),
  type: v.union(v.literal("image"), v.literal("link"), v.literal("note")),
  status: v.union(v.literal("processing"), v.literal("ready"), v.literal("failed")),
  title: v.optional(v.string()),
  description: v.optional(v.string()),
  url: v.optional(v.string()),
  storageId: v.optional(v.id("_storage")),
  aspectRatio: v.optional(v.number()),
  capturedAt: v.optional(v.number()),
  latitude: v.optional(v.number()),
  longitude: v.optional(v.number()),
  isSticker: v.optional(v.boolean()),
  tags: v.array(v.string()),
  content: v.optional(v.string()),
  siteName: v.optional(v.string()),
  heroImageUrl: v.optional(v.string()),
  note: v.optional(v.string()),
  intents: v.optional(v.array(expIntent)),
  products: v.optional(v.array(expProduct)),
  productsStatus: v.optional(expProductsStatus),
  searchText: v.string(),
  processingAttempts: v.optional(v.number()),
  failureReason: v.optional(
    v.union(v.literal("fetch"), v.literal("ai"), v.literal("internal")),
  ),
};
const expEnrichedItem = v.object({
  ...expItemFields,
  imageUrl: v.union(v.string(), v.null()),
});
const expEnrichedItemWithSpaces = v.object({
  ...expItemFields,
  imageUrl: v.union(v.string(), v.null()),
  spaces: v.array(v.object({ _id: v.id("spaces"), name: v.string() })),
});
const expSpaceFields = {
  _id: v.id("spaces"),
  _creationTime: v.number(),
  userId: v.string(),
  name: v.string(),
  description: v.optional(v.string()),
  dynamic: v.optional(v.boolean()),
  savedCount: v.number(),
  suggestedCount: v.number(),
};
const expListSpacesRow = v.object({
  ...expSpaceFields,
  itemCount: v.number(),
  suggestionCount: v.number(),
  previews: v.array(
    v.object({
      url: v.string(),
      type: v.union(v.literal("image"), v.literal("link"), v.literal("note")),
      aspectRatio: v.optional(v.number()),
      suggested: v.boolean(),
    }),
  ),
});
const expGetSpace = v.union(
  v.object({
    ...expSpaceFields,
    items: v.array(
      v.object({
        ...expItemFields,
        imageUrl: v.union(v.string(), v.null()),
        spaceIntents: v.optional(v.array(expIntent)),
      }),
    ),
    suggestions: v.array(expEnrichedItem),
  }),
  v.null(),
);

type AnyValidator = Validator<unknown, "required" | "optional", string>;
const jsonOf = (validator: AnyValidator) =>
  (validator as unknown as { json: unknown }).json;
const argsOf = (fn: unknown) =>
  JSON.parse((fn as { exportArgs(): string }).exportArgs());
const returnsOf = (fn: unknown) =>
  JSON.parse((fn as { exportReturns(): string }).exportReturns());

const itemIdArg = { id: v.id("items") };
const memberArgs = { itemId: v.id("items"), spaceId: v.id("spaces") };

const PUBLIC_SURFACE: [string, unknown, Record<string, AnyValidator>, AnyValidator][] = [
  ["items.listItems", itemsModule.listItems, {}, v.array(expEnrichedItem)],
  ["items.getItem", itemsModule.getItem, itemIdArg,
    v.union(expEnrichedItemWithSpaces, v.null())],
  ["items.searchItems", itemsModule.searchItems, { query: v.string() },
    v.array(expEnrichedItem)],
  ["items.similarItems", itemsModule.similarItems, itemIdArg, v.array(expEnrichedItem)],
  ["items.generateUploadUrl", itemsModule.generateUploadUrl, {}, v.string()],
  ["items.createImageItem", itemsModule.createImageItem, {
    storageId: v.id("_storage"),
    aspectRatio: v.optional(v.number()),
    isSticker: v.optional(v.boolean()),
    capturedAt: v.optional(v.number()),
    latitude: v.optional(v.number()),
    longitude: v.optional(v.number()),
    spaceId: v.optional(v.id("spaces")),
  }, v.id("items")],
  ["items.createLinkItem", itemsModule.createLinkItem,
    { url: v.string(), spaceId: v.optional(v.id("spaces")) }, v.id("items")],
  ["items.createNoteItem", itemsModule.createNoteItem,
    { text: v.string(), spaceId: v.optional(v.id("spaces")) }, v.id("items")],
  ["items.findLinks", itemsModule.findLinks, itemIdArg, v.null()],
  ["items.deleteItem", itemsModule.deleteItem, itemIdArg, v.null()],
  ["spaces.listSpaces", spacesModule.listSpaces, {}, v.array(expListSpacesRow)],
  ["spaces.getSpace", spacesModule.getSpace, { id: v.id("spaces") }, expGetSpace],
  ["spaces.createSpace", spacesModule.createSpace, {
    name: v.string(),
    description: v.optional(v.string()),
    dynamic: v.optional(v.boolean()),
  }, v.id("spaces")],
  ["spaces.updateSpace", spacesModule.updateSpace, {
    id: v.id("spaces"),
    name: v.optional(v.string()),
    dynamic: v.optional(v.boolean()),
  }, v.null()],
  ["spaces.deleteSpace", spacesModule.deleteSpace, { id: v.id("spaces") }, v.null()],
  ["spaces.addItemToSpace", spacesModule.addItemToSpace, memberArgs, v.null()],
  ["spaces.removeItemFromSpace", spacesModule.removeItemFromSpace, memberArgs, v.null()],
  ["spaces.acceptSuggestion", spacesModule.acceptSuggestion, memberArgs, v.null()],
  ["spaces.dismissSuggestion", spacesModule.dismissSuggestion, memberArgs, v.null()],
  ["spaces.acceptAllSuggestions", spacesModule.acceptAllSuggestions,
    { spaceId: v.id("spaces") }, v.null()],
];

describe("public function surface contract (spec §0.1)", () => {
  test.each(PUBLIC_SURFACE.map(([name, fn, args, returns]) => [name, fn, args, returns] as const))(
    "%s args and returns match the old API field-by-field",
    (_name, fn, expectedArgs, expectedReturns) => {
      expect(argsOf(fn)).toEqual(jsonOf(v.object(expectedArgs)));
      expect(returnsOf(fn)).toEqual(jsonOf(expectedReturns));
    },
  );

  test("every public function of the old surface exists", () => {
    expect(PUBLIC_SURFACE).toHaveLength(20);
  });
});

describe("schema contract (spec §2)", () => {
  test("spaceItems has by_item_space, by_space, by_item and no by_user (Z1/Z9)", () => {
    const table = exportedTable("spaceItems");
    const byName = new Map(
      table.indexes.map((i) => [i.indexDescriptor, i.fields]),
    );
    expect(byName.get("by_item_space")).toEqual(["itemId", "spaceId"]);
    expect(byName.get("by_space")).toEqual(["spaceId"]);
    expect(byName.get("by_item")).toEqual(["itemId"]);
    expect(byName.has("by_user")).toBe(false);
  });

  test("items keeps by_user and the search_text search index", () => {
    const table = exportedTable("items");
    const byName = new Map(
      table.indexes.map((i) => [i.indexDescriptor, i.fields]),
    );
    expect(byName.get("by_user")).toEqual(["userId"]);
    expect(
      table.searchIndexes.map((i) => i.indexDescriptor),
    ).toEqual(["search_text"]);
  });

  test("spaces has by_user", () => {
    const table = exportedTable("spaces");
    expect(
      table.indexes.map((i) => i.indexDescriptor),
    ).toEqual(["by_user"]);
  });
});
