/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

// Fake timers keep 0-delay scheduled AI jobs pending — these tests assert
// synchronous state, and a background pipeline run would race them.
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function makeTest() {
  const t = convexTest(schema, modules);
  return {
    t,
    asAli: t.withIdentity({ subject: "user_ali" }),
    asVeli: t.withIdentity({ subject: "user_veli" }),
  };
}

async function storeBlob(t: ReturnType<typeof convexTest>): Promise<Id<"_storage">> {
  return await t.run(async (ctx) => {
    return await ctx.storage.store(new Blob([new Uint8Array([1, 2, 3])]));
  });
}

async function scheduledNames(t: ReturnType<typeof convexTest>): Promise<string[]> {
  return await t.run(async (ctx) => {
    const jobs = await ctx.db.system.query("_scheduled_functions").collect();
    return jobs.map((j) => j.name);
  });
}

describe("auth boundary", () => {
  test("every public items function rejects unauthenticated callers", async () => {
    const { t } = makeTest();
    await expect(t.query(api.items.listItems, {})).rejects.toThrow("Not authenticated");
    await expect(t.mutation(api.items.createNoteItem, { text: "x" })).rejects.toThrow(
      "Not authenticated",
    );
    await expect(t.mutation(api.items.generateUploadUrl, {})).rejects.toThrow(
      "Not authenticated",
    );
  });
});

describe("create → processing lifecycle", () => {
  test("createNoteItem inserts a processing item and schedules the pipeline", async () => {
    const { t, asAli } = makeTest();
    const itemId = await asAli.mutation(api.items.createNoteItem, { text: "buy milk" });
    const item = await t.run((ctx) => ctx.db.get(itemId));
    expect(item).toMatchObject({
      type: "note",
      status: "processing",
      note: "buy milk",
      userId: "user_ali",
      tags: [],
      searchText: "",
    });
    expect(await scheduledNames(t)).toEqual(["ai:processItem"]);
  });

  test("createNoteItem rejects blank text", async () => {
    const { asAli } = makeTest();
    await expect(
      asAli.mutation(api.items.createNoteItem, { text: "   " }),
    ).rejects.toThrow("Note text is empty");
  });

  test("createLinkItem normalizes bare domains and rejects empties", async () => {
    const { t, asAli } = makeTest();
    const itemId = await asAli.mutation(api.items.createLinkItem, {
      url: " example.com/a ",
    });
    const item = await t.run((ctx) => ctx.db.get(itemId));
    expect(item?.url).toBe("https://example.com/a");
    await expect(asAli.mutation(api.items.createLinkItem, { url: "  " })).rejects.toThrow(
      "Invalid URL",
    );
  });

  test("createImageItem validates aspect ratio and location", async () => {
    const { t, asAli } = makeTest();
    const storageId = await storeBlob(t);
    await expect(
      asAli.mutation(api.items.createImageItem, { storageId, aspectRatio: -1 }),
    ).rejects.toThrow("Invalid aspectRatio");
    await expect(
      asAli.mutation(api.items.createImageItem, { storageId, latitude: 10 }),
    ).rejects.toThrow("Invalid location");
    const itemId = await asAli.mutation(api.items.createImageItem, {
      storageId,
      aspectRatio: 1.5,
      latitude: 41,
      longitude: 29,
    });
    const item = await t.run((ctx) => ctx.db.get(itemId));
    expect(item).toMatchObject({ type: "image", status: "processing", aspectRatio: 1.5 });
  });

  test("creating into a space files a saved membership and bumps the counter", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "Notes" });
    const itemId = await asAli.mutation(api.items.createNoteItem, {
      text: "note",
      spaceId,
    });
    const joins = await t.run((ctx) =>
      ctx.db
        .query("spaceItems")
        .withIndex("by_item_space", (q) => q.eq("itemId", itemId).eq("spaceId", spaceId))
        .collect(),
    );
    expect(joins).toHaveLength(1);
    expect(joins[0]).toMatchObject({ status: "saved", userId: "user_ali" });
    const space = await t.run((ctx) => ctx.db.get(spaceId));
    expect(space?.savedCount).toBe(1);
    expect(space?.suggestedCount).toBe(0);
  });

  test("creating into someone else's space throws", async () => {
    const { asAli, asVeli } = makeTest();
    const spaceId = await asVeli.mutation(api.spaces.createSpace, { name: "Veli's" });
    await expect(
      asAli.mutation(api.items.createNoteItem, { text: "n", spaceId }),
    ).rejects.toThrow("Space not found");
  });
});

describe("finalize / fail internals", () => {
  test("finalizeItem rebuilds searchText, resets attempts, sets ready", async () => {
    const { t, asAli } = makeTest();
    const itemId = await asAli.mutation(api.items.createNoteItem, { text: "n" });
    await t.run((ctx) => ctx.db.patch(itemId, { processingAttempts: 2 }));
    await t.mutation(internal.items.finalizeItem, {
      itemId,
      title: "Milk Run",
      description: "Buy Milk",
      tags: ["errand"],
      siteName: undefined,
      status: "ready",
    });
    const item = await t.run((ctx) => ctx.db.get(itemId));
    expect(item?.status).toBe("ready");
    expect(item?.searchText).toBe("milk run buy milk errand");
    expect(item?.processingAttempts).toBeUndefined();
  });

  test("failItem records the failure class", async () => {
    const { t, asAli } = makeTest();
    const itemId = await asAli.mutation(api.items.createNoteItem, { text: "n" });
    await t.mutation(internal.items.failItem, { itemId, reason: "fetch" });
    const item = await t.run((ctx) => ctx.db.get(itemId));
    expect(item).toMatchObject({ status: "failed", failureReason: "fetch" });
  });

  test("markProcessingAttempt counts up", async () => {
    const { t, asAli } = makeTest();
    const itemId = await asAli.mutation(api.items.createNoteItem, { text: "n" });
    expect(await t.mutation(internal.items.markProcessingAttempt, { itemId })).toBe(1);
    expect(await t.mutation(internal.items.markProcessingAttempt, { itemId })).toBe(2);
  });
});

async function makeReadyItem(
  t: ReturnType<typeof convexTest>,
  as: ReturnType<ReturnType<typeof convexTest>["withIdentity"]>,
  fields: { title: string; description?: string; tags?: string[] },
): Promise<Id<"items">> {
  const itemId = await as.mutation(api.items.createNoteItem, { text: fields.title });
  await t.mutation(internal.items.finalizeItem, {
    itemId,
    title: fields.title,
    description: fields.description ?? "",
    tags: fields.tags ?? [],
    status: "ready",
  });
  return itemId;
}

describe("queries", () => {
  test("listItems returns only the caller's items, newest first, enriched", async () => {
    const { t, asAli, asVeli } = makeTest();
    await asAli.mutation(api.items.createNoteItem, { text: "first" });
    await asAli.mutation(api.items.createNoteItem, { text: "second" });
    await asVeli.mutation(api.items.createNoteItem, { text: "other user" });
    const items = await asAli.query(api.items.listItems, {});
    expect(items).toHaveLength(2);
    expect(items.map((i) => i.note)).toEqual(["second", "first"]);
    expect(items[0]).toHaveProperty("imageUrl", null);
  });

  test("listItemsPaginated pages through the same data", async () => {
    const { asAli } = makeTest();
    for (let i = 0; i < 3; i++) {
      await asAli.mutation(api.items.createNoteItem, { text: `n${i}` });
    }
    const page1 = await asAli.query(api.items.listItemsPaginated, {
      paginationOpts: { numItems: 2, cursor: null },
    });
    expect(page1.page).toHaveLength(2);
    expect(page1.isDone).toBe(false);
    const page2 = await asAli.query(api.items.listItemsPaginated, {
      paginationOpts: { numItems: 2, cursor: page1.continueCursor },
    });
    expect(page2.page).toHaveLength(1);
    expect(page2.isDone).toBe(true);
  });

  test("getItem returns null for missing or foreign items", async () => {
    const { asAli, asVeli } = makeTest();
    const itemId = await asVeli.mutation(api.items.createNoteItem, { text: "v" });
    expect(await asAli.query(api.items.getItem, { id: itemId })).toBeNull();
  });

  test("getItem lists only saved space memberships as chips", async () => {
    const { t, asAli } = makeTest();
    const itemId = await asAli.mutation(api.items.createNoteItem, { text: "n" });
    const savedSpace = await asAli.mutation(api.spaces.createSpace, { name: "Saved" });
    const suggestedSpace = await asAli.mutation(api.spaces.createSpace, {
      name: "Suggested",
      dynamic: true,
    });
    await asAli.mutation(api.spaces.addItemToSpace, { itemId, spaceId: savedSpace });
    await t.mutation(internal.items.setSpacesForItem, {
      itemId,
      spaceIds: [suggestedSpace],
    });
    const item = await asAli.query(api.items.getItem, { id: itemId });
    expect(item?.spaces).toEqual([{ _id: savedSpace, name: "Saved" }]);
  });

  test("searchItems: empty query is [], results are scoped to the caller", async () => {
    const { t, asAli, asVeli } = makeTest();
    await makeReadyItem(t, asAli, { title: "espresso brewing" });
    await makeReadyItem(t, asVeli, { title: "espresso other user" });
    expect(await asAli.query(api.items.searchItems, { query: "   " })).toEqual([]);
    const hits = await asAli.query(api.items.searchItems, { query: "espresso" });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.title).toBe("espresso brewing");
  });

  test("similarItems surfaces lexical neighbors, none for foreign/processing subjects", async () => {
    const { t, asAli } = makeTest();
    const subject = await makeReadyItem(t, asAli, {
      title: "espresso",
      tags: ["coffee"],
    });
    await makeReadyItem(t, asAli, { title: "another espresso brewing guide", tags: ["coffee"] });
    await makeReadyItem(t, asAli, { title: "unrelated", tags: ["cars"] });
    const similar = await asAli.query(api.items.similarItems, { id: subject });
    expect(similar).toHaveLength(1);
    expect(similar[0]?.tags).toEqual(["coffee"]);
    const processing = await asAli.mutation(api.items.createNoteItem, { text: "p" });
    expect(await asAli.query(api.items.similarItems, { id: processing })).toEqual([]);
  });
});

describe("findLinks", () => {
  test("only ready items search; searching state is idempotent", async () => {
    const { t, asAli } = makeTest();
    const itemId = await asAli.mutation(api.items.createNoteItem, { text: "n" });
    // Still processing → no-op.
    await asAli.mutation(api.items.findLinks, { id: itemId });
    let item = await t.run((ctx) => ctx.db.get(itemId));
    expect(item?.productsStatus).toBeUndefined();

    await t.mutation(internal.items.finalizeItem, {
      itemId, title: "t", description: "", tags: [], status: "ready",
    });
    await asAli.mutation(api.items.findLinks, { id: itemId });
    item = await t.run((ctx) => ctx.db.get(itemId));
    expect(item?.productsStatus).toBe("searching");
    const before = (await scheduledNames(t)).filter((n) => n.includes("findProductLinks"));
    // Double press while searching → no second job.
    await asAli.mutation(api.items.findLinks, { id: itemId });
    const after = (await scheduledNames(t)).filter((n) => n.includes("findProductLinks"));
    expect(after).toEqual(before);
  });

  test("foreign items throw", async () => {
    const { asAli, asVeli } = makeTest();
    const itemId = await asVeli.mutation(api.items.createNoteItem, { text: "v" });
    await expect(asAli.mutation(api.items.findLinks, { id: itemId })).rejects.toThrow(
      "Item not found",
    );
  });
});

describe("deleteItem", () => {
  test("cascades joins, maintains counters, removes the blob", async () => {
    const { t, asAli } = makeTest();
    const storageId = await storeBlob(t);
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "S" });
    const itemId = await asAli.mutation(api.items.createImageItem, {
      storageId,
      spaceId,
    });
    await asAli.mutation(api.items.deleteItem, { id: itemId });
    expect(await t.run((ctx) => ctx.db.get(itemId))).toBeNull();
    const joins = await t.run((ctx) =>
      ctx.db.query("spaceItems").withIndex("by_item", (q) => q.eq("itemId", itemId)).collect(),
    );
    expect(joins).toEqual([]);
    const space = await t.run((ctx) => ctx.db.get(spaceId));
    expect(space?.savedCount).toBe(0);
    expect(await t.run((ctx) => ctx.storage.getUrl(storageId))).toBeNull();
  });

  test("foreign delete throws (mutations throw where gets return null)", async () => {
    const { asAli, asVeli } = makeTest();
    const itemId = await asVeli.mutation(api.items.createNoteItem, { text: "v" });
    await expect(asAli.mutation(api.items.deleteItem, { id: itemId })).rejects.toThrow(
      "Item not found",
    );
  });
});

describe("suggestion internals (Z1 single-row invariant)", () => {
  test("setSpacesForItem only writes suggested rows into dynamic spaces and withdraws stale ones", async () => {
    const { t, asAli } = makeTest();
    const itemId = await makeReadyItem(t, asAli, { title: "t" });
    const dynamicSpace = await asAli.mutation(api.spaces.createSpace, {
      name: "Dyn", dynamic: true,
    });
    const staticSpace = await asAli.mutation(api.spaces.createSpace, { name: "Static" });

    await t.mutation(internal.items.setSpacesForItem, {
      itemId, spaceIds: [dynamicSpace, staticSpace],
    });
    const all = await t.run((ctx) =>
      ctx.db.query("spaceItems").withIndex("by_item", (q) => q.eq("itemId", itemId)).collect(),
    );
    // Static space is invisible to the pipeline.
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ spaceId: dynamicSpace, status: "suggested" });
    expect(await t.run((ctx) => ctx.db.get(dynamicSpace)).then((s) => s?.suggestedCount)).toBe(1);

    // A rerun with an empty set withdraws the suggestion (and its count).
    await t.mutation(internal.items.setSpacesForItem, { itemId, spaceIds: [] });
    const after = await t.run((ctx) =>
      ctx.db.query("spaceItems").withIndex("by_item", (q) => q.eq("itemId", itemId)).collect(),
    );
    expect(after).toEqual([]);
    expect(await t.run((ctx) => ctx.db.get(dynamicSpace)).then((s) => s?.suggestedCount)).toBe(0);
  });

  test("setSpacesForItem never touches saved or dismissed rows", async () => {
    const { t, asAli } = makeTest();
    const itemId = await makeReadyItem(t, asAli, { title: "t" });
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "D", dynamic: true });
    await asAli.mutation(api.spaces.addItemToSpace, { itemId, spaceId });

    // Saved row survives a withdrawal pass…
    await t.mutation(internal.items.setSpacesForItem, { itemId, spaceIds: [] });
    let row = await t.run((ctx) =>
      ctx.db
        .query("spaceItems")
        .withIndex("by_item_space", (q) => q.eq("itemId", itemId).eq("spaceId", spaceId))
        .unique(),
    );
    expect(row?.status).toBe("saved");

    // …and blocks a re-suggest (no duplicate row, status unchanged).
    await t.mutation(internal.items.setSpacesForItem, { itemId, spaceIds: [spaceId] });
    const rows = await t.run((ctx) =>
      ctx.db.query("spaceItems").withIndex("by_item", (q) => q.eq("itemId", itemId)).collect(),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("saved");
  });

  test("suggestItemsForSpace dedupes, skips existing rows, only writes suggested", async () => {
    const { t, asAli, asVeli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "S" });
    const mine = await makeReadyItem(t, asAli, { title: "mine" });
    const filed = await makeReadyItem(t, asAli, { title: "filed" });
    const foreign = await makeReadyItem(t, asVeli, { title: "foreign" });
    await asAli.mutation(api.spaces.addItemToSpace, { itemId: filed, spaceId });

    await t.mutation(internal.items.suggestItemsForSpace, {
      spaceId,
      itemIds: [mine, mine, filed, foreign],
    });
    const rows = await t.run((ctx) =>
      ctx.db.query("spaceItems").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect(),
    );
    const byItem = new Map(rows.map((r) => [r.itemId, r.status]));
    expect(rows).toHaveLength(2);
    expect(byItem.get(mine)).toBe("suggested");
    expect(byItem.get(filed)).toBe("saved");
    expect(byItem.has(foreign)).toBe(false);
    const space = await t.run((ctx) => ctx.db.get(spaceId));
    expect(space?.suggestedCount).toBe(1);
    expect(space?.savedCount).toBe(1);
  });
});
