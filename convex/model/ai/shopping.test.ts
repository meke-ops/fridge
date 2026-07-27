import { describe, expect, test } from "vitest";
import { buildShoppingSearchUrl, parseShoppingResults } from "./shopping";

describe("parseShoppingResults", () => {
  test("maps the fields the client renders", () => {
    const products = parseShoppingResults({
      shopping_results: [
        {
          title: " Leather Sofa ",
          product_link: "https://shop.example/sofa",
          price: "$1,299.00",
          source: "West Elm",
          thumbnail: "https://cdn.example/sofa.jpg",
        },
      ],
    });
    expect(products).toEqual([
      {
        title: "Leather Sofa",
        url: "https://shop.example/sofa",
        price: "$1,299.00",
        merchant: "West Elm",
        thumbnailUrl: "https://cdn.example/sofa.jpg",
      },
    ]);
  });

  test("falls back from product_link to link", () => {
    const [p] = parseShoppingResults({
      shopping_results: [{ title: "Chair", link: "https://a.example/c" }],
    });
    expect(p?.url).toBe("https://a.example/c");
  });

  test("drops entries without a title or a real http(s) url", () => {
    expect(
      parseShoppingResults({
        shopping_results: [
          { title: "", product_link: "https://x.example/" },
          { title: "No url at all" },
          { title: "Bad scheme", product_link: "ftp://x.example/" },
          { title: "Good", product_link: "http://ok.example/p" },
        ],
      }),
    ).toEqual([{ title: "Good", url: "http://ok.example/p" }]);
  });

  test("non-string optional fields are omitted, not crashed on", () => {
    const [p] = parseShoppingResults({
      shopping_results: [
        {
          title: "Odd",
          product_link: "https://x.example/",
          price: 12.5,
          source: null,
          thumbnail: {},
        },
      ],
    });
    expect(p).toEqual({ title: "Odd", url: "https://x.example/" });
  });

  test("titles are cut to 120 characters", () => {
    const [p] = parseShoppingResults({
      shopping_results: [
        { title: "T".repeat(200), product_link: "https://x.example/" },
      ],
    });
    expect(p?.title).toHaveLength(120);
  });

  test("caps at 5 products", () => {
    const results = Array.from({ length: 9 }, (_, i) => ({
      title: `P${i}`,
      product_link: `https://x.example/${i}`,
    }));
    expect(parseShoppingResults({ shopping_results: results })).toHaveLength(5);
  });

  test.each([null, undefined, "nope", 42, {}, { shopping_results: "x" }])(
    "hostile payload %p yields []",
    (payload) => {
      expect(parseShoppingResults(payload)).toEqual([]);
    },
  );
});

describe("buildShoppingSearchUrl", () => {
  test("the full request URL is exact", () => {
    expect(buildShoppingSearchUrl("red shoes", "K")).toBe(
      "https://serpapi.com/search.json?engine=google_shopping&gl=us&hl=en&q=red+shoes&api_key=K",
    );
  });

  test("targets google_shopping with an encoded query", () => {
    const url = new URL(buildShoppingSearchUrl("leather sofa & chair", "KEY1"));
    expect(url.hostname).toBe("serpapi.com");
    expect(url.searchParams.get("engine")).toBe("google_shopping");
    expect(url.searchParams.get("q")).toBe("leather sofa & chair");
    expect(url.searchParams.get("api_key")).toBe("KEY1");
    expect(url.searchParams.get("gl")).toBe("us");
    expect(url.searchParams.get("hl")).toBe("en");
  });
});
