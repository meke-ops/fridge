import { describe, expect, test } from "vitest";
import {
  INTENTS_PROMPT_BLOCK,
  SYSTEM_PROMPT,
  buildImageClassifyText,
  buildLinkClassifyPrompt,
  buildNoteClassifyPrompt,
  buildProductQueryPrompt,
  buildRecommendPrompt,
  buildSteerPrompt,
  IMAGE_PRODUCT_QUERY_TEXT,
  intentSchema,
  itemAnalysisSchema,
  productQuerySchema,
  recommendSchema,
  spacesPromptBlock,
  steerSchema,
} from "./prompts";

describe("zod schemas", () => {
  test("itemAnalysisSchema accepts a full analysis", () => {
    const parsed = itemAnalysisSchema.parse({
      title: "Espresso Guide",
      description: "A guide.",
      tags: ["coffee"],
      spaceNames: ["Kitchen"],
      intents: [{ kind: "copy", label: "Copy", value: "x" }],
    });
    expect(parsed.title).toBe("Espresso Guide");
  });

  test("itemAnalysisSchema rejects a missing field and a bogus intent kind", () => {
    expect(() =>
      itemAnalysisSchema.parse({ description: "d", tags: [], spaceNames: [], intents: [] }),
    ).toThrow();
    expect(() =>
      itemAnalysisSchema.parse({
        title: "t",
        description: "d",
        tags: [],
        spaceNames: [],
        intents: [{ kind: "teleport", label: "Go", value: "x" }],
      }),
    ).toThrow();
  });

  test("recommendSchema requires integer item numbers", () => {
    expect(recommendSchema.parse({ itemNumbers: [1, 5] }).itemNumbers).toEqual([1, 5]);
    expect(() => recommendSchema.parse({ itemNumbers: [1.5] })).toThrow();
  });

  test("productQuerySchema and steerSchema shapes", () => {
    expect(productQuerySchema.parse({ query: "" }).query).toBe("");
    expect(
      steerSchema.parse({ intents: [{ kind: "open_url", label: "Shop", value: "https://g" }] })
        .intents,
    ).toHaveLength(1);
  });
});

describe("prompt golden text (behavior parity with the old backend)", () => {
  // Expected literals are transcribed from reference/backend/convex/ai.ts
  // (brand renamed to Fridge) — the prompt text IS the behavior.
  test("system prompt is exact", () => {
    expect(SYSTEM_PROMPT).toBe(
      "You are the classifier for Fridge, a save-it-for-later app. Titles must be short and punchy — like a label on a folder, not a headline. Aim for 2-4 words, never a full sentence, and never end with a period.",
    );
  });

  test("intents block lines are exact", () => {
    expect(INTENTS_PROMPT_BLOCK.split("\n")).toEqual([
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
    ]);
  });

  test("schema field descriptions are exact", () => {
    expect(itemAnalysisSchema.shape.title.description).toBe(
      "A very short title, ideally 2-4 words and never more than ~6. No trailing punctuation, no full sentences.",
    );
    expect(itemAnalysisSchema.shape.description.description).toBe(
      "A 1-2 sentence summary of what this item is",
    );
    expect(itemAnalysisSchema.shape.tags.description).toBe(
      "4-8 lowercase tags, each one or two words",
    );
    expect(itemAnalysisSchema.shape.spaceNames.description).toBe(
      "The names of the provided spaces this item clearly belongs to; empty if none match",
    );
    expect(itemAnalysisSchema.shape.intents.description).toBe(
      "0-5 pressable actions that would be genuinely useful for this item. Empty if none clearly apply; do not pad.",
    );
    expect(recommendSchema.shape.itemNumbers.description).toBe(
      "The numbers of the items that clearly belong in this space; empty if none",
    );
    expect(productQuerySchema.shape.query.description).toBe(
      "A concise shopping search query for the primary product: brand (if identifiable) + product type + distinguishing attributes, e.g. 'west elm leather sofa cognac'. Empty string if there is no identifiable product.",
    );
    expect(steerSchema.shape.intents.description).toBe(
      "0-3 actions that serve the space's purpose for this item. Empty if none genuinely apply; do not pad.",
    );
  });

  test("intent schema payload guidance is exact", () => {
    expect(intentSchema.shape.kind.description).toBe(
      "The action type. open_url: open a link / deep-link into a native app via an https URL. copy: copy exact text. web_search: search a term. open_maps: open a place. call/message: a phone number. email: an email address. add_event: add a calendar event.",
    );
    expect(intentSchema.shape.label.description).toBe(
      "Short button text, 1-3 words, e.g. 'Open in X', 'Copy address', 'Call'. No trailing punctuation.",
    );
    expect(intentSchema.shape.value.description).toBe(
      "The payload. open_url: a real https:// URL you can actually see (never a guessed id). copy: the exact text. web_search: the query. open_maps: place/address. call/message: phone number. email: email address. add_event: event title.",
    );
  });

  test("builder head sentences and steering bullets are exact", () => {
    const link = buildLinkClassifyPrompt({
      url: "https://x/", spacesBlock: "SB", page: {},
    });
    expect(link).toContain(
      "You are helping organize a save-it-for-later app. Analyze this saved web page and produce a title, a 1-2 sentence description, 4-8 lowercase tags (one or two words each), and matching space names.",
    );
    expect(buildImageClassifyText("SB")).toContain(
      "You are helping organize a save-it-for-later app. Analyze this saved image and produce a short evocative title, a 1-2 sentence description of what it shows, 4-8 lowercase tags (one or two words each), and matching space names.",
    );
    expect(buildNoteClassifyPrompt("n", "SB")).toContain(
      "You are helping organize a save-it-for-later app. Analyze this saved note and produce a short evocative title, a 1-2 sentence description, 4-8 lowercase tags (one or two words each), and matching space names.",
    );
    const rec = buildRecommendPrompt({ name: "R" }, []);
    expect(rec).toContain(
      "You are helping organize a save-it-for-later app. The user just created a space (a themed collection) and Fridge recommends a few existing saves for it — the user decides which to keep.",
    );
    expect(rec).toContain(
      "Below is a numbered list of the user's saved items. Return the numbers of a handful of items that CLEARLY belong in this space — quality over quantity, high-confidence picks only, at most 8. If nothing clearly fits, return an empty array.",
    );
    expect(IMAGE_PRODUCT_QUERY_TEXT).toBe(
      "Identify the primary product shown in this image and produce a shopping search query for it. If nothing in the image is a purchasable product, return an empty query.",
    );
    expect(buildProductQueryPrompt({ tags: [] })).toContain(
      "Identify the primary purchasable product described by this saved item and produce a shopping search query for it. If it does not describe a product, return an empty query.",
    );
    const steer = buildSteerPrompt("S", { tags: [] });
    expect(steer).toContain(
      `You are helping a save-it-for-later app. The user filed a saved item into their space "S" — treat that title as a statement of purpose and propose up to 3 actions ('intents') that serve it for this specific item.`,
    );
    expect(steer).toContain(
      "- Shopping/wishlist space: identify the product and include an open_url intent to a Google Shopping search, https://www.google.com/search?tbm=shop&q=PRODUCT+QUERY, labeled like 'Shop this'.",
    );
    expect(steer).toContain(
      "- Travel space: prefer open_maps for places and open_url for official/booking pages you can actually see.",
    );
    expect(steer).toContain(
      "- Recipes/cooking space: a web_search for the dish or an open_url to the recipe.",
    );
    expect(steer).toContain(
      "Only propose intents that genuinely serve this space's purpose — the item's general actions already exist elsewhere. An empty list is fine.",
    );
    expect(steer).toContain("Steering by space purpose:");
  });

  test("builders join their sections with blank lines (full structure goldens)", () => {
    const link = buildLinkClassifyPrompt({
      url: "https://x/", spacesBlock: "SB",
      page: { title: "T", siteName: "S", description: "D", content: "C" },
    });
    expect(link.split("\n\n").slice(1, 6)).toEqual([
      "SB",
      "URL: https://x/",
      "Page title: T",
      "Site: S",
      "Meta description: D",
    ]);
    expect(link).toContain("Page content:\nC");

    const note = buildNoteClassifyPrompt("N", "SB");
    expect(note.split("\n\n").slice(1, 3)).toEqual(["SB", "Note:\nN"]);

    expect(buildImageClassifyText("SB").split("\n\n")[1]).toBe("SB");

    const product = buildProductQueryPrompt({
      title: "P", description: "D", tags: ["t1", "t2"], url: "https://u/", note: "N",
    });
    expect(product.split("\n").slice(1)).toEqual([
      "Title: P",
      "Description: D",
      "Tags: t1, t2",
      "URL: https://u/",
      "Note: N",
    ]);

    const steer = buildSteerPrompt("S", {
      title: "I", description: "D", tags: ["t"], url: "https://u/",
    });
    const sections = steer.split("\n\n");
    expect(sections[1]).toBe("Item title: I\nDescription: D\nTags: t\nURL: https://u/");
    expect(sections[3]).toBe("Steering by space purpose:");

    const rec = buildRecommendPrompt({ name: "R", description: "RD" }, [
      { title: "A", description: "AD", tags: ["x"] },
      { title: "B", description: undefined, tags: [] },
    ]);
    const recSections = rec.split("\n\n");
    expect(recSections[1]).toBe('Space name: "R"\nSpace description: RD');
    expect(recSections[3]).toBe("1. A — AD — tags: x\n2. B");
  });

  test("spacesPromptBlock exact texts", () => {
    expect(spacesPromptBlock([])).toBe(
      "The user has no spaces yet, so spaceNames must be an empty array.",
    );
    expect(spacesPromptBlock([{ name: "K" }])).toBe(
      `The user organizes items into spaces. Candidate spaces:\n- "K"\n\nIn spaceNames, include only the exact names of spaces this item CLEARLY belongs to. Only include confident matches. If none clearly match, return an empty array.`,
    );
  });
});

describe("prompt builders", () => {

  test("spacesPromptBlock: empty set forces empty spaceNames", () => {
    expect(spacesPromptBlock([])).toContain("spaceNames must be an empty array");
  });

  test("spacesPromptBlock lists names with optional descriptions", () => {
    const block = spacesPromptBlock([
      { name: "Kitchen", description: "recipes" },
      { name: "Travel" },
    ]);
    expect(block).toContain('"Kitchen": recipes');
    expect(block).toContain('"Travel"');
    expect(block).toContain("CLEARLY belongs");
  });

  test("link prompt carries url, page metadata, capped content, and the intents block", () => {
    const prompt = buildLinkClassifyPrompt({
      url: "https://x.example/a",
      spacesBlock: spacesPromptBlock([]),
      page: {
        title: "Page T",
        siteName: "Site",
        description: "Meta D",
        content: "C".repeat(9000),
      },
    });
    expect(prompt).toContain("URL: https://x.example/a");
    expect(prompt).toContain("Page title: Page T");
    expect(prompt).toContain("Site: Site");
    expect(prompt).toContain("Meta description: Meta D");
    expect(prompt).toContain("C".repeat(6000));
    expect(prompt).not.toContain("C".repeat(6001));
    expect(prompt).toContain(INTENTS_PROMPT_BLOCK);
  });

  test("link prompt says so when no content was extracted", () => {
    const prompt = buildLinkClassifyPrompt({
      url: "https://x.example/a",
      spacesBlock: spacesPromptBlock([]),
      page: {},
    });
    expect(prompt).toContain("No page content could be extracted.");
  });

  test("note prompt caps the note text at 8000 chars", () => {
    const prompt = buildNoteClassifyPrompt("N".repeat(9000), spacesPromptBlock([]));
    expect(prompt).toContain("N".repeat(8000));
    expect(prompt).not.toContain("N".repeat(8001));
  });

  test("image classify text embeds the spaces block", () => {
    const text = buildImageClassifyText(spacesPromptBlock([{ name: "Art" }]));
    expect(text).toContain('"Art"');
    expect(text).toContain(INTENTS_PROMPT_BLOCK);
  });

  test("recommend prompt numbers items from 1 and includes space description", () => {
    const prompt = buildRecommendPrompt(
      { name: "Reading", description: "long reads" },
      [
        { title: "First", description: "d1", tags: ["a", "b"] },
        { title: undefined, description: undefined, tags: [] },
      ],
    );
    expect(prompt).toContain('Space name: "Reading"');
    expect(prompt).toContain("Space description: long reads");
    expect(prompt).toContain("1. First — d1 — tags: a, b");
    expect(prompt).toContain("2. (untitled)");
    expect(prompt).toContain("at most 8");
  });

  test("product query prompt includes item facts and caps the note", () => {
    const prompt = buildProductQueryPrompt({
      title: "Sofa",
      description: "Leather",
      tags: ["furniture"],
      url: "https://x.example",
      note: "n".repeat(3000),
    });
    expect(prompt).toContain("Title: Sofa");
    expect(prompt).toContain("n".repeat(2000));
    expect(prompt).not.toContain("n".repeat(2001));
    expect(IMAGE_PRODUCT_QUERY_TEXT).toContain("shopping search query");
  });

  test("recommend prompt omits the description line when the space has none", () => {
    const prompt = buildRecommendPrompt({ name: "Bare" }, [
      { title: "A", description: undefined, tags: [] },
    ]);
    expect(prompt).not.toContain("Space description:");
    expect(prompt).toContain("1. A");
  });

  test("product query prompt with a minimal item has only the title line", () => {
    const prompt = buildProductQueryPrompt({ tags: [] });
    expect(prompt).toContain("Title: (untitled)");
    expect(prompt).not.toContain("Description:");
    expect(prompt).not.toContain("Tags:");
    expect(prompt).not.toContain("URL:");
    expect(prompt).not.toContain("Note:");
  });

  test("steer prompt with a minimal item keeps only the title line", () => {
    const prompt = buildSteerPrompt("travel", { tags: [] });
    expect(prompt).toContain("Item title: (untitled)");
    expect(prompt).not.toContain("Description:");
    expect(prompt).not.toContain("Tags:");
    expect(prompt).not.toContain("URL: ");
  });

  test("steer prompt treats the space title as purpose", () => {
    const prompt = buildSteerPrompt("apartment shopping", {
      title: "Couch",
      description: "A couch",
      tags: ["furniture"],
      url: "https://x.example/c",
    });
    expect(prompt).toContain('"apartment shopping"');
    expect(prompt).toContain("Item title: Couch");
    expect(prompt).toContain("Shopping/wishlist");
    expect(prompt).toContain(INTENTS_PROMPT_BLOCK);
  });
});
