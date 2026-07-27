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

type T = ReturnType<typeof makeTest>["t"];

/** Z2 invariant: every space's denormalized counters equal the true row counts. */
async function expectCountersConsistent(t: T): Promise<void> {
  await t.run(async (ctx) => {
    const spaces = await ctx.db.query("spaces").collect();
    for (const space of spaces) {
      const joins = await ctx.db
        .query("spaceItems")
        .withIndex("by_space", (q) => q.eq("spaceId", space._id))
        .collect();
      const saved = joins.filter((j) => (j.status ?? "saved") === "saved").length;
      const suggested = joins.filter((j) => j.status === "suggested").length;
      expect(
        { name: space.name, savedCount: space.savedCount, suggestedCount: space.suggestedCount },
      ).toEqual({ name: space.name, savedCount: saved, suggestedCount: suggested });
    }
  });
}

async function makeReadyItem(t: T, subject = "user_ali", title = "item"): Promise<Id<"items">> {
  const as = t.withIdentity({ subject });
  const itemId = await as.mutation(api.items.createNoteItem, { text: title });
  await t.mutation(internal.items.finalizeItem, {
    itemId, title, description: "", tags: [], status: "ready",
  });
  return itemId;
}

async function suggest(t: T, itemId: Id<"items">, spaceId: Id<"spaces">): Promise<void> {
  await t.mutation(internal.items.suggestItemsForSpace, { spaceId, itemIds: [itemId] });
}

async function scheduled(t: T, name: string): Promise<number> {
  return await t.run(async (ctx) => {
    const jobs = await ctx.db.system.query("_scheduled_functions").collect();
    return jobs.filter((j) => j.name === name).length;
  });
}

describe("space CRUD", () => {
  test("createSpace trims, rejects empties, zeroes counters, always schedules a recommendation pass", async () => {
    const { t, asAli } = makeTest();
    await expect(asAli.mutation(api.spaces.createSpace, { name: "  " })).rejects.toThrow(
      "Space name is empty",
    );
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "  Reading  " });
    const space = await t.run((ctx) => ctx.db.get(spaceId));
    expect(space).toMatchObject({ name: "Reading", dynamic: false, savedCount: 0, suggestedCount: 0 });
    expect(await scheduled(t, "spaces:recommendForSpace")).toBe(0); // wrong module name never used
    expect(await scheduled(t, "ai:recommendForSpace")).toBe(1);
  });

  test("updateSpace renames and re-runs recommendations only on dynamic false→true", async () => {
    const { t, asAli, asVeli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "A" });
    await expect(
      asVeli.mutation(api.spaces.updateSpace, { id: spaceId, name: "X" }),
    ).rejects.toThrow("Space not found");
    await expect(
      asAli.mutation(api.spaces.updateSpace, { id: spaceId, name: " " }),
    ).rejects.toThrow("Space name is empty");

    await asAli.mutation(api.spaces.updateSpace, { id: spaceId, dynamic: true });
    expect(await scheduled(t, "ai:recommendForSpace")).toBe(2); // create + toggle
    await asAli.mutation(api.spaces.updateSpace, { id: spaceId, dynamic: true });
    expect(await scheduled(t, "ai:recommendForSpace")).toBe(2); // true→true is quiet
    await asAli.mutation(api.spaces.updateSpace, { id: spaceId, name: "Renamed" });
    const space = await t.run((ctx) => ctx.db.get(spaceId));
    expect(space?.name).toBe("Renamed");
  });

  test("deleteSpace removes joins but items survive", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "S" });
    const itemId = await makeReadyItem(t);
    await asAli.mutation(api.spaces.addItemToSpace, { itemId, spaceId });
    await asAli.mutation(api.spaces.deleteSpace, { id: spaceId });
    expect(await t.run((ctx) => ctx.db.get(spaceId))).toBeNull();
    expect(await t.run((ctx) => ctx.db.get(itemId))).not.toBeNull();
    const joins = await t.run((ctx) =>
      ctx.db.query("spaceItems").withIndex("by_space", (q) => q.eq("spaceId", spaceId)).collect(),
    );
    expect(joins).toEqual([]);
  });
});

describe("membership state machine + counters (Z1/Z2)", () => {
  test("addItemToSpace files, upgrades a suggestion, overrides a dismissal — one row throughout", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "S" });
    const itemId = await makeReadyItem(t);

    await asAli.mutation(api.spaces.addItemToSpace, { itemId, spaceId });
    await expectCountersConsistent(t);
    // Idempotent re-add: still one row, no extra steering job.
    const steerBefore = await scheduled(t, "ai:steerItemForSpace");
    await asAli.mutation(api.spaces.addItemToSpace, { itemId, spaceId });
    expect(await scheduled(t, "ai:steerItemForSpace")).toBe(steerBefore);

    const rows = await t.run((ctx) =>
      ctx.db.query("spaceItems").withIndex("by_item", (q) => q.eq("itemId", itemId)).collect(),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("saved");
    await expectCountersConsistent(t);

    // Dismissed → direct add overrides the dismissal.
    const item2 = await makeReadyItem(t, "user_ali", "second");
    await suggest(t, item2, spaceId);
    await asAli.mutation(api.spaces.dismissSuggestion, { itemId: item2, spaceId });
    await asAli.mutation(api.spaces.addItemToSpace, { itemId: item2, spaceId });
    const row2 = await t.run((ctx) =>
      ctx.db
        .query("spaceItems")
        .withIndex("by_item_space", (q) => q.eq("itemId", item2).eq("spaceId", spaceId))
        .unique(),
    );
    expect(row2?.status).toBe("saved");
    await expectCountersConsistent(t);
  });

  test("acceptSuggestion flips only a live suggestion and tolerates double taps", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "S" });
    const itemId = await makeReadyItem(t);
    await suggest(t, itemId, spaceId);
    await expectCountersConsistent(t);

    await asAli.mutation(api.spaces.acceptSuggestion, { itemId, spaceId });
    await expectCountersConsistent(t);
    expect(await scheduled(t, "ai:steerItemForSpace")).toBe(1);

    // Double tap: no state change, no second steering job.
    await asAli.mutation(api.spaces.acceptSuggestion, { itemId, spaceId });
    expect(await scheduled(t, "ai:steerItemForSpace")).toBe(1);
    const row = await t.run((ctx) =>
      ctx.db
        .query("spaceItems")
        .withIndex("by_item_space", (q) => q.eq("itemId", itemId).eq("spaceId", spaceId))
        .unique(),
    );
    expect(row?.status).toBe("saved");
  });

  test("dismissSuggestion is a tombstone: never surfaced, blocks re-suggest, counters drop", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "S", dynamic: true });
    const itemId = await makeReadyItem(t);
    await suggest(t, itemId, spaceId);
    await asAli.mutation(api.spaces.dismissSuggestion, { itemId, spaceId });
    await expectCountersConsistent(t);

    const space = await asAli.query(api.spaces.getSpace, { id: spaceId });
    expect(space?.items).toEqual([]);
    expect(space?.suggestions).toEqual([]);

    // The pipeline cannot resurrect it.
    await t.mutation(internal.items.setSpacesForItem, { itemId, spaceIds: [spaceId] });
    await suggest(t, itemId, spaceId);
    const row = await t.run((ctx) =>
      ctx.db
        .query("spaceItems")
        .withIndex("by_item_space", (q) => q.eq("itemId", itemId).eq("spaceId", spaceId))
        .unique(),
    );
    expect(row?.status).toBe("dismissed");
    await expectCountersConsistent(t);
  });

  test("removeItemFromSpace deletes only saved rows", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "S" });
    const itemId = await makeReadyItem(t);
    await suggest(t, itemId, spaceId);
    // A pending suggestion is not the user's membership — remove is a no-op.
    await asAli.mutation(api.spaces.removeItemFromSpace, { itemId, spaceId });
    let row = await t.run((ctx) =>
      ctx.db
        .query("spaceItems")
        .withIndex("by_item_space", (q) => q.eq("itemId", itemId).eq("spaceId", spaceId))
        .unique(),
    );
    expect(row?.status).toBe("suggested");

    await asAli.mutation(api.spaces.acceptSuggestion, { itemId, spaceId });
    await asAli.mutation(api.spaces.removeItemFromSpace, { itemId, spaceId });
    row = await t.run((ctx) =>
      ctx.db
        .query("spaceItems")
        .withIndex("by_item_space", (q) => q.eq("itemId", itemId).eq("spaceId", spaceId))
        .unique(),
    );
    expect(row).toBeNull();
    await expectCountersConsistent(t);
  });

  test("acceptAllSuggestions flips at most 50 rows and fans out ONE batch steering action (Z4)", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "Bulk" });
    // 55 ready items suggested into the space (inserted directly for speed —
    // still through the single-writer helper via suggestItemsForSpace).
    const itemIds: Id<"items">[] = [];
    for (let i = 0; i < 55; i++) {
      const itemId = await t.run(async (ctx) =>
        ctx.db.insert("items", {
          userId: "user_ali", type: "note", status: "ready", note: `n${i}`,
          tags: [], searchText: `bulk item ${i}`,
        }),
      );
      itemIds.push(itemId);
    }
    await t.mutation(internal.items.suggestItemsForSpace, { spaceId, itemIds });
    await expectCountersConsistent(t);

    await asAli.mutation(api.spaces.acceptAllSuggestions, { spaceId });
    const space = await t.run((ctx) => ctx.db.get(spaceId));
    expect(space?.savedCount).toBe(50);
    expect(space?.suggestedCount).toBe(5);
    await expectCountersConsistent(t);
    expect(await scheduled(t, "ai:steerItemsForSpace")).toBe(1);
    expect(await scheduled(t, "ai:steerItemForSpace")).toBe(0);
  });
});

describe("space queries", () => {
  test("listSpaces reads denormalized counts and builds ≤3 previews, saved first", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "Gallery" });
    // Two saved link items with hero images + one suggested with hero.
    for (let i = 0; i < 2; i++) {
      const itemId = await t.run(async (ctx) =>
        ctx.db.insert("items", {
          userId: "user_ali", type: "link", status: "ready",
          heroImageUrl: `https://img.example/${i}.png`, tags: [], searchText: "",
        }),
      );
      await asAli.mutation(api.spaces.addItemToSpace, { itemId, spaceId });
    }
    const suggestedItem = await t.run(async (ctx) =>
      ctx.db.insert("items", {
        userId: "user_ali", type: "link", status: "ready",
        heroImageUrl: "https://img.example/s.png", tags: [], searchText: "",
      }),
    );
    await suggest(t, suggestedItem, spaceId);
    // And one bare note (no cover) — contributes to counts, not previews.
    const noteId = await t.run(async (ctx) =>
      ctx.db.insert("items", {
        userId: "user_ali", type: "note", status: "ready", note: "n",
        tags: [], searchText: "",
      }),
    );
    await asAli.mutation(api.spaces.addItemToSpace, { itemId: noteId, spaceId });

    const [listed] = await asAli.query(api.spaces.listSpaces, {});
    expect(listed?.itemCount).toBe(3);
    expect(listed?.suggestionCount).toBe(1);
    expect(listed?.previews.length).toBeLessThanOrEqual(3);
    expect(listed?.previews.every((p) => p.url.startsWith("https://img.example/"))).toBe(true);
    // Saved covers come before the suggested one.
    const suggestedFlags = listed?.previews.map((p) => p.suggested) ?? [];
    expect(suggestedFlags.slice(0, 2)).toEqual([false, false]);
  });

  test("getSpace is null for foreign spaces and carries per-membership intents", async () => {
    const { t, asAli, asVeli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "Mine" });
    expect(await asVeli.query(api.spaces.getSpace, { id: spaceId })).toBeNull();

    const itemId = await makeReadyItem(t);
    await asAli.mutation(api.spaces.addItemToSpace, { itemId, spaceId });
    await t.mutation(internal.spaces.setMembershipIntentsInternal, {
      itemId, spaceId,
      intents: [{ kind: "web_search", label: "Search", value: "q" }],
    });
    const space = await asAli.query(api.spaces.getSpace, { id: spaceId });
    expect(space?.items[0]?.spaceIntents).toEqual([
      { kind: "web_search", label: "Search", value: "q" },
    ]);
    expect(space?.suggestions).toEqual([]);
  });

  test("steering intents only ever land on saved rows", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "S" });
    const itemId = await makeReadyItem(t);
    await suggest(t, itemId, spaceId);
    await t.mutation(internal.spaces.setMembershipIntentsInternal, {
      itemId, spaceId,
      intents: [{ kind: "copy", label: "Copy", value: "x" }],
    });
    const row = await t.run((ctx) =>
      ctx.db
        .query("spaceItems")
        .withIndex("by_item_space", (q) => q.eq("itemId", itemId).eq("spaceId", spaceId))
        .unique(),
    );
    expect(row?.intents).toBeUndefined();
  });

  test("auth boundary on space functions", async () => {
    const { t } = makeTest();
    await expect(t.query(api.spaces.listSpaces, {})).rejects.toThrow("Not authenticated");
    await expect(
      t.mutation(api.spaces.createSpace, { name: "X" }),
    ).rejects.toThrow("Not authenticated");
  });
});
