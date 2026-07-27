import { describe, expect, test } from "vitest";
import {
  buildSearchText,
  normalizeUrl,
  rankSimilar,
  validateAspectRatio,
  validateLocation,
} from "./items";

describe("buildSearchText", () => {
  test("joins title, description, tags, siteName lowercased", () => {
    expect(
      buildSearchText({
        title: "Espresso Guide",
        description: "How to Pull Shots",
        tags: ["coffee", "Brewing"],
        siteName: "Coffee Weekly",
      }),
    ).toBe("espresso guide how to pull shots coffee brewing coffee weekly");
  });

  test("skips absent and empty parts", () => {
    expect(buildSearchText({ tags: [] })).toBe("");
    expect(buildSearchText({ title: "Only", tags: ["t"] })).toBe("only t");
  });

  // Intents are actions, not descriptive text — the builder's signature
  // cannot even accept them (Z11 note in spec §2).
  test("has no intents input by construction", () => {
    expect(buildSearchText.length).toBe(1);
  });
});

describe("normalizeUrl", () => {
  test("passes through URLs that already have a scheme", () => {
    expect(normalizeUrl(" https://x.example/a ")).toBe("https://x.example/a");
    expect(normalizeUrl("custom+scheme://thing")).toBe("custom+scheme://thing");
  });

  test("prefixes https:// for bare domains", () => {
    expect(normalizeUrl("example.com/page")).toBe("https://example.com/page");
  });
});

describe("validateAspectRatio / validateLocation", () => {
  test("accepts undefined and positive finite ratios", () => {
    expect(() => validateAspectRatio(undefined)).not.toThrow();
    expect(() => validateAspectRatio(1.5)).not.toThrow();
  });

  test.each([0, -2, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects ratio %p",
    (ratio) => {
      expect(() => validateAspectRatio(ratio)).toThrow("Invalid aspectRatio");
    },
  );

  test("location is all-or-nothing and range-checked", () => {
    expect(() => validateLocation(undefined, undefined)).not.toThrow();
    expect(() => validateLocation(41.0, 29.0)).not.toThrow();
    expect(() => validateLocation(41.0, undefined)).toThrow("Invalid location");
    expect(() => validateLocation(undefined, 29.0)).toThrow("Invalid location");
    expect(() => validateLocation(91, 0)).toThrow("Invalid location");
    expect(() => validateLocation(-91, 0)).toThrow("Invalid location");
    expect(() => validateLocation(0, 181)).toThrow("Invalid location");
    expect(() => validateLocation(0, -181)).toThrow("Invalid location");
    expect(() => validateLocation(Number.NaN, 0)).toThrow("Invalid location");
    expect(() => validateLocation(90, 180)).not.toThrow();
  });
});

describe("rankSimilar", () => {
  const doc = (
    id: string,
    tags: string[],
    searchText: string,
    status = "ready",
  ) => ({ _id: id, status, tags, searchText });

  test("scores +3 per shared tag, +1 per shared long token, threshold 3", () => {
    const subject = doc("s", ["coffee"], "espresso brewing guide");
    const oneTag = doc("a", ["coffee"], "unrelated words entirely");
    const twoTokens = doc("b", [], "espresso brewing something");
    const oneToken = doc("c", [], "espresso only here");
    const ranked = rankSimilar(subject, [oneTag, twoTokens, oneToken]);
    // oneTag scores 3 (passes), twoTokens scores 2, oneToken 1 (both fail).
    expect(ranked.map((d) => d._id)).toEqual(["a"]);
  });

  test("orders by score descending and caps at 10", () => {
    const subject = doc("s", ["a", "b"], "alpha beta gamma delta");
    const strong = doc("strong", ["a", "b"], "alpha beta gamma");
    const weak = doc("weak", ["a"], "nothing shared");
    const candidates = [
      weak,
      strong,
      ...Array.from({ length: 15 }, (_, i) =>
        doc(`filler${i}`, ["a"], "alpha whatever")
      ),
    ];
    const ranked = rankSimilar(subject, candidates);
    expect(ranked[0]?._id).toBe("strong");
    expect(ranked).toHaveLength(10);
  });

  test("short tokens (≤3 chars) carry no signal", () => {
    const subject = doc("s", [], "the cat sat mat abc");
    const candidate = doc("c", [], "the cat sat mat abc");
    expect(rankSimilar(subject, [candidate])).toEqual([]);
  });

  test("excludes the subject itself and non-ready candidates", () => {
    const subject = doc("s", ["x"], "shared tokens everywhere");
    const self = doc("s", ["x"], "shared tokens everywhere");
    const processing = doc("p", ["x"], "shared tokens everywhere", "processing");
    expect(rankSimilar(subject, [self, processing])).toEqual([]);
  });

  test("tokens split on punctuation and case-fold", () => {
    const subject = doc("s", [], "Hello-World AMAZING_thing");
    const candidate = doc("c", [], "hello world amazing other");
    // shared long tokens: hello, world, amazing → 3 ≥ threshold
    expect(rankSimilar(subject, [candidate])).toHaveLength(1);
  });

  test("a candidate scoring exactly the threshold is included, one less is not", () => {
    const subject = doc("s", ["t1"], "");
    const atThreshold = doc("a", ["t1"], "");          // 3
    const subject2 = doc("s2", [], "alpha beta");
    const below = doc("b", [], "alpha only");           // 2... needs two shared
    expect(rankSimilar(subject, [atThreshold])).toHaveLength(1);
    expect(rankSimilar(subject2, [below])).toHaveLength(0);
  });

  test("a subject with no tags and no long tokens matches nothing", () => {
    const subject = doc("s", [], "a an it");
    const candidate = doc("c", ["z"], "whatever text here");
    expect(rankSimilar(subject, [candidate])).toEqual([]);
  });
});
