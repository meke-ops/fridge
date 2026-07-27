/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import schema from "./schema";

// The AI SDK is mocked wholesale: S3 tests exercise orchestration —
// idempotency, retry classification, fan-out limits, name mapping — never a
// real model call.
const generateObjectMock = vi.fn();
vi.mock("ai", () => ({
  generateObject: (...args: unknown[]) => generateObjectMock(...args),
}));

const modules = import.meta.glob("./**/*.ts");

function makeTest() {
  const t = convexTest(schema, modules);
  return { t, asAli: t.withIdentity({ subject: "user_ali" }) };
}

type T = ReturnType<typeof makeTest>["t"];

const analysis = (over: Record<string, unknown> = {}) => ({
  object: {
    title: "Nice Title",
    description: "A description.",
    tags: ["One", " two "],
    spaceNames: [],
    intents: [],
    ...over,
  },
});

function stubFetchRoutes(routes: Record<string, () => Response | Promise<Response>>) {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input);
    for (const [prefix, make] of Object.entries(routes)) {
      if (url.startsWith(prefix)) {
        return await make();
      }
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
}

// Fake timers keep 0-delay scheduled jobs (creation-time processItem,
// createSpace's recommendation pass) pending instead of racing the test and
// consuming the model mock.
beforeEach(() => {
  vi.useFakeTimers();
  generateObjectMock.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function getItemDoc(t: T, id: Id<"items">): Promise<Doc<"items"> | null> {
  return await t.run((ctx) => ctx.db.get(id));
}

async function getSpaceDoc(t: T, id: Id<"spaces">): Promise<Doc<"spaces"> | null> {
  return await t.run((ctx) => ctx.db.get(id));
}

async function pendingJobs(t: T, name: string) {
  return await t.run(async (ctx) => {
    const jobs = await ctx.db.system.query("_scheduled_functions").collect();
    return jobs.filter((j) => j.name === name && j.state.kind === "pending");
  });
}

describe("processItem", () => {
  test("note happy path: classifies, finalizes ready, maps space names case-insensitively", async () => {
    const { t, asAli } = makeTest();
    const dyn = await asAli.mutation(api.spaces.createSpace, { name: "Reading List", dynamic: true });
    await asAli.mutation(api.spaces.createSpace, { name: "Static" });
    const itemId = await asAli.mutation(api.items.createNoteItem, { text: "long article to read" });

    generateObjectMock.mockResolvedValueOnce(
      analysis({
        spaceNames: ["  reading list ", "Nonexistent"],
        intents: [
          { kind: "copy", label: "Copy", value: "x" },
          { kind: "teleport", label: "Go", value: "y" },
        ],
      }),
    );
    await t.action(internal.ai.processItem, { itemId });

    const item = await getItemDoc(t, itemId);
    expect(item).toMatchObject({
      status: "ready",
      title: "Nice Title",
      tags: ["one", "two"],
      searchText: "nice title a description. one two",
      intents: [{ kind: "copy", label: "Copy", value: "x" }],
    });
    // The wiring contract: the Gemini model via the google provider, the
    // Fridge system prompt, and the note text reaching the prompt.
    const call = generateObjectMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect((call.model as { modelId: string }).modelId).toBe("gemini-3.1-flash-lite");
    expect((call.model as { provider: string }).provider).toContain("google");
    expect(String(call.system)).toContain("You are the classifier for Fridge");
    expect(String(call.prompt)).toContain("Note:\nlong article to read");
    const row = await t.run((ctx) =>
      ctx.db
        .query("spaceItems")
        .withIndex("by_item_space", (q) => q.eq("itemId", itemId).eq("spaceId", dyn))
        .unique(),
    );
    expect(row?.status).toBe("suggested");
    // Only the dynamic space heard about it.
    const all = await t.run((ctx) =>
      ctx.db.query("spaceItems").withIndex("by_item", (q) => q.eq("itemId", itemId)).collect(),
    );
    expect(all).toHaveLength(1);
  });

  test("Z5 idempotency: a second run on a non-processing item is a no-op", async () => {
    const { t, asAli } = makeTest();
    const itemId = await asAli.mutation(api.items.createNoteItem, { text: "n" });
    generateObjectMock.mockResolvedValueOnce(analysis());
    await t.action(internal.ai.processItem, { itemId });
    expect(generateObjectMock).toHaveBeenCalledTimes(1);
    await t.action(internal.ai.processItem, { itemId });
    expect(generateObjectMock).toHaveBeenCalledTimes(1);
  });

  test("steering fan-out goes to spaces the user filed the item into while processing", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "Filed" });
    const itemId = await asAli.mutation(api.items.createNoteItem, { text: "n", spaceId });
    generateObjectMock.mockResolvedValueOnce(analysis());
    await t.action(internal.ai.processItem, { itemId });
    expect(await pendingJobs(t, "ai:steerItemForSpace")).toHaveLength(1);
  });

  test("Z6 transient failure: reschedules itself with backoff, then fails after the retry cap", async () => {
    const { t, asAli } = makeTest();
    const itemId = await asAli.mutation(api.items.createNoteItem, { text: "n" });
    const transient = Object.assign(new Error("rate limited"), { statusCode: 429 });

    // The item's creation already left one pending processItem job.
    const base = (await pendingJobs(t, "ai:processItem")).length;

    generateObjectMock.mockRejectedValueOnce(transient);
    await t.action(internal.ai.processItem, { itemId });
    let item = await getItemDoc(t, itemId);
    expect(item?.status).toBe("processing");
    expect(item?.processingAttempts).toBe(1);
    expect((await pendingJobs(t, "ai:processItem")).length).toBe(base + 1);

    generateObjectMock.mockRejectedValueOnce(transient);
    await t.action(internal.ai.processItem, { itemId });
    expect((await getItemDoc(t, itemId))?.processingAttempts).toBe(2);

    // Third transient failure exhausts the budget (2 retries) → failed.
    generateObjectMock.mockRejectedValueOnce(transient);
    await t.action(internal.ai.processItem, { itemId });
    item = await getItemDoc(t, itemId);
    expect(item).toMatchObject({ status: "failed", failureReason: "ai" });
  });

  test("Z6 permanent failure fails immediately with the fetch class", async () => {
    const { t, asAli } = makeTest();
    stubFetchRoutes({ "https://gone.example/": () => new Response("", { status: 404 }) });
    const itemId = await asAli.mutation(api.items.createLinkItem, { url: "https://gone.example/x" });
    const base = (await pendingJobs(t, "ai:processItem")).length;
    await t.action(internal.ai.processItem, { itemId });
    const item = await getItemDoc(t, itemId);
    expect(item).toMatchObject({ status: "failed", failureReason: "fetch" });
    // No retry was scheduled — a permanent failure dies on the spot.
    expect((await pendingJobs(t, "ai:processItem")).length).toBe(base);
    expect(generateObjectMock).not.toHaveBeenCalled();
  });

  test("Z7: a link pointing into private address space fails without any fetch", async () => {
    const { t, asAli } = makeTest();
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const itemId = await asAli.mutation(api.items.createLinkItem, { url: "http://169.254.169.254/meta" });
    await t.action(internal.ai.processItem, { itemId });
    const item = await getItemDoc(t, itemId);
    expect(item).toMatchObject({ status: "failed", failureReason: "fetch" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("link happy path: page metadata flows into the finalized item", async () => {
    const { t, asAli } = makeTest();
    stubFetchRoutes({
      "https://blog.example/": () =>
        new Response(
          `<html><head><title>Post</title>
           <meta property="og:site_name" content="Blog">
           <meta property="og:image" content="https://blog.example/h.png">
           <meta property="og:image:width" content="100">
           <meta property="og:image:height" content="50">
           </head><body><article><p>Body text of the article, long enough to extract and keep for rendering later on.</p><p>Second paragraph with more words to satisfy readability scoring thresholds here.</p></article></body></html>`,
          { headers: { "content-type": "text/html" } },
        ),
    });
    const itemId = await asAli.mutation(api.items.createLinkItem, { url: "https://blog.example/post" });
    generateObjectMock.mockResolvedValueOnce(analysis());
    await t.action(internal.ai.processItem, { itemId });
    const item = await getItemDoc(t, itemId);
    expect(item).toMatchObject({
      status: "ready",
      siteName: "Blog",
      heroImageUrl: "https://blog.example/h.png",
      aspectRatio: 2,
    });
    expect(item?.content).toContain("Body text of the article");
  });
});

describe("recommendForSpace", () => {
  async function readyItems(t: T, count: number): Promise<Id<"items">[]> {
    const ids: Id<"items">[] = [];
    for (let i = 0; i < count; i++) {
      ids.push(
        await t.run((ctx) =>
          ctx.db.insert("items", {
            userId: "user_ali", type: "note", status: "ready", note: `n${i}`,
            title: `Item ${i}`, tags: [], searchText: `item ${i}`,
          }),
        ),
      );
    }
    return ids;
  }

  test("suggests model picks, ignores out-of-range numbers, caps at 8, excludes members", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "S" });
    const ids = await readyItems(t, 12);
    await asAli.mutation(api.spaces.addItemToSpace, { itemId: ids[0]!, spaceId });

    // Candidates exclude the filed item → 11 numbered entries. The model
    // answers with every number plus junk; only 8 valid ones survive.
    generateObjectMock.mockResolvedValueOnce({
      object: { itemNumbers: [99, 0, -1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
    });
    await t.action(internal.ai.recommendForSpace, { spaceId });
    const space = await getSpaceDoc(t, spaceId);
    expect(space?.suggestedCount).toBe(8);
    expect(space?.savedCount).toBe(1);
  });

  test("a model failure is swallowed — the space just gets no suggestions", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "S" });
    await readyItems(t, 2);
    generateObjectMock.mockRejectedValueOnce(new Error("model down"));
    await expect(t.action(internal.ai.recommendForSpace, { spaceId })).resolves.toBeNull();
    expect((await getSpaceDoc(t, spaceId))?.suggestedCount).toBe(0);
  });

  test("no ready candidates → no model call", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "Empty" });
    await t.action(internal.ai.recommendForSpace, { spaceId });
    expect(generateObjectMock).not.toHaveBeenCalled();
  });
});

describe("findProductLinks", () => {
  async function readyProductItem(t: T): Promise<Id<"items">> {
    return await t.run((ctx) =>
      ctx.db.insert("items", {
        userId: "user_ali", type: "note", status: "ready", note: "leather sofa",
        title: "Sofa", tags: ["furniture"], searchText: "sofa",
        productsStatus: "searching",
      }),
    );
  }

  test("missing SERPAPI_KEY → failed", async () => {
    const { t } = makeTest();
    vi.stubEnv("SERPAPI_KEY", "");
    const itemId = await readyProductItem(t);
    await t.action(internal.ai.findProductLinks, { itemId });
    expect((await getItemDoc(t, itemId))?.productsStatus).toBe("failed");
  });

  test("empty model query = not a product = successful empty result", async () => {
    const { t } = makeTest();
    vi.stubEnv("SERPAPI_KEY", "K");
    const itemId = await readyProductItem(t);
    generateObjectMock.mockResolvedValueOnce({ object: { query: "  " } });
    await t.action(internal.ai.findProductLinks, { itemId });
    const item = await getItemDoc(t, itemId);
    expect(item?.productsStatus).toBe("ready");
    expect(item?.products).toEqual([]);
  });

  test("SerpAPI results land on the item, capped and parsed defensively", async () => {
    const { t } = makeTest();
    vi.stubEnv("SERPAPI_KEY", "K");
    stubFetchRoutes({
      "https://serpapi.com/": () =>
        new Response(
          JSON.stringify({
            shopping_results: Array.from({ length: 9 }, (_, i) => ({
              title: `P${i}`, product_link: `https://shop.example/${i}`, price: "$1",
            })),
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });
    const itemId = await readyProductItem(t);
    generateObjectMock.mockResolvedValueOnce({ object: { query: "leather sofa" } });
    await t.action(internal.ai.findProductLinks, { itemId });
    const item = await getItemDoc(t, itemId);
    expect(item?.productsStatus).toBe("ready");
    expect(item?.products).toHaveLength(5);
    expect(item?.products?.[0]).toMatchObject({ title: "P0", url: "https://shop.example/0" });
  });

  test("a SerpAPI failure flips status to failed but keeps previous products", async () => {
    const { t } = makeTest();
    vi.stubEnv("SERPAPI_KEY", "K");
    stubFetchRoutes({ "https://serpapi.com/": () => new Response("", { status: 500 }) });
    const itemId = await t.run((ctx) =>
      ctx.db.insert("items", {
        userId: "user_ali", type: "note", status: "ready", note: "x",
        tags: [], searchText: "",
        products: [{ title: "Old", url: "https://old.example/" }],
        productsStatus: "searching",
      }),
    );
    generateObjectMock.mockResolvedValueOnce({ object: { query: "q" } });
    await t.action(internal.ai.findProductLinks, { itemId });
    const item = await getItemDoc(t, itemId);
    expect(item?.productsStatus).toBe("failed");
    expect(item?.products).toEqual([{ title: "Old", url: "https://old.example/" }]);
  });
});

describe("steering", () => {
  test("steerItemForSpace writes ≤3 sanitized intents to the saved membership row", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "Shop" });
    const itemId = await t.run((ctx) =>
      ctx.db.insert("items", {
        userId: "user_ali", type: "note", status: "ready", note: "sofa",
        title: "Sofa", tags: [], searchText: "sofa",
      }),
    );
    await asAli.mutation(api.spaces.addItemToSpace, { itemId, spaceId });
    generateObjectMock.mockResolvedValueOnce({
      object: {
        intents: [
          { kind: "open_url", label: "Shop this", value: "https://g/1" },
          { kind: "open_url", label: "B", value: "https://g/2" },
          { kind: "open_url", label: "C", value: "https://g/3" },
          { kind: "open_url", label: "D", value: "https://g/4" },
        ],
      },
    });
    await t.action(internal.ai.steerItemForSpace, { itemId, spaceId });
    const row = await t.run((ctx) =>
      ctx.db
        .query("spaceItems")
        .withIndex("by_item_space", (q) => q.eq("itemId", itemId).eq("spaceId", spaceId))
        .unique(),
    );
    expect(row?.intents).toHaveLength(3);
    expect(row?.intents?.[0]).toMatchObject({ label: "Shop this" });
  });

  test("a non-ready item is a no-op (no model call)", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "S" });
    const itemId = await asAli.mutation(api.items.createNoteItem, { text: "n", spaceId });
    await t.action(internal.ai.steerItemForSpace, { itemId, spaceId });
    expect(generateObjectMock).not.toHaveBeenCalled();
  });

  test("steerItemsForSpace covers the whole batch", async () => {
    const { t, asAli } = makeTest();
    const spaceId = await asAli.mutation(api.spaces.createSpace, { name: "S" });
    const itemIds: Id<"items">[] = [];
    for (let i = 0; i < 3; i++) {
      const itemId = await t.run((ctx) =>
        ctx.db.insert("items", {
          userId: "user_ali", type: "note", status: "ready", note: `n${i}`,
          tags: [], searchText: "",
        }),
      );
      await asAli.mutation(api.spaces.addItemToSpace, { itemId, spaceId });
      itemIds.push(itemId);
    }
    generateObjectMock.mockResolvedValue({
      object: { intents: [{ kind: "copy", label: "Copy", value: "x" }] },
    });
    await t.action(internal.ai.steerItemsForSpace, { spaceId, itemIds });
    expect(generateObjectMock).toHaveBeenCalledTimes(3);
    for (const itemId of itemIds) {
      const row = await t.run((ctx) =>
        ctx.db
          .query("spaceItems")
          .withIndex("by_item_space", (q) => q.eq("itemId", itemId).eq("spaceId", spaceId))
          .unique(),
      );
      expect(row?.intents).toHaveLength(1);
    }
  });
});

describe("backfillImageAspectRatios (Z8)", () => {
  test("fills ratios from stored header bytes, one page at a time", async () => {
    const { t } = makeTest();
    // A 100×50 PNG in storage, attached to an image item without a ratio.
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
      0, 0, 0, 100, 0, 0, 0, 50, 8, 6, 0, 0, 0,
    ]);
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob([png])));
    const withRatio = await t.run((ctx) =>
      ctx.db.insert("items", {
        userId: "u", type: "image", status: "ready", storageId,
        aspectRatio: 1, tags: [], searchText: "",
      }),
    );
    const needsRatio = await t.run((ctx) =>
      ctx.db.insert("items", {
        userId: "u", type: "image", status: "ready", storageId,
        tags: [], searchText: "",
      }),
    );
    const result = await t.action(internal.ai.backfillImageAspectRatios, { cursor: null });
    expect(result.updated).toBe(1);
    expect(result.continueCursor).toBeNull();
    expect((await getItemDoc(t, needsRatio))?.aspectRatio).toBe(2);
    expect((await getItemDoc(t, withRatio))?.aspectRatio).toBe(1);
  });
});
