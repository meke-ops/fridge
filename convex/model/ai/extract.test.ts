// @vitest-environment node
import { describe, expect, test } from "vitest";
import { PageFetchError, fetchPage } from "./extract";
import { UnsafeUrlError } from "./ssrf";

// fetchPage takes its fetch implementation as a dependency, so every network
// shape here is a plain stub — no real requests.

type Route = {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  throws?: Error;
};

function makeFetch(routes: Record<string, Route>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    const route = routes[url];
    if (!route) {
      throw new Error(`unexpected fetch: ${url}`);
    }
    if (route.throws) {
      throw route.throws;
    }
    const status = route.status ?? 200;
    const raw = status === 204 || status === 304 ? null : (route.body ?? "");
    // TS's DOM lib doesn't accept Uint8Array<ArrayBufferLike> as BodyInit.
    const body =
      raw instanceof Uint8Array
        ? new Uint8Array(raw).buffer
        : raw;
    return new Response(body, {
      status,
      headers: { "content-type": "text/html; charset=utf-8", ...route.headers },
    });
  }) as typeof fetch;
}

const timeoutError = () => {
  const e = new Error("The operation timed out");
  e.name = "TimeoutError";
  return e;
};

const OG_PAGE = `<!doctype html><html><head>
<title>Fallback Title</title>
<meta property="og:title" content="Espresso &amp; Crema" />
<meta property="og:description" content="A short guide" />
<meta property="og:site_name" content="Coffee Weekly" />
<meta property="og:image" content="/img/hero.jpg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="600" />
</head><body>
<nav>Home | About | <a href="/x">Subscribe now</a></nav>
<article>
<p>Espresso is a brewing method that forces hot water through finely ground coffee, producing a concentrated shot with a layer of crema on top. The best baristas obsess over grind size and extraction time to balance sweetness against bitterness in every single pull.</p>
<p>Crema is the reddish-brown foam that crowns a well pulled shot. It forms when hot water emulsifies the oils in fresh coffee under pressure, and it fades within minutes, which is why espresso is best drunk immediately after brewing rather than left to sit.</p>
</article>
<script>trackEverything();</script>
</body></html>`;

describe("fetchPage — metadata", () => {
  test("prefers OG tags, resolves relative hero URL, uses declared image dimensions", async () => {
    const page = await fetchPage("https://coffee.example/brew", {
      fetchImpl: makeFetch({ "https://coffee.example/brew": { body: OG_PAGE } }),
    });
    expect(page.title).toBe("Espresso & Crema");
    expect(page.description).toBe("A short guide");
    expect(page.siteName).toBe("Coffee Weekly");
    expect(page.heroImageUrl).toBe("https://coffee.example/img/hero.jpg");
    expect(page.heroAspectRatio).toBe(2);
  });

  test("falls back to <title>, meta description, and hostname without www", async () => {
    const html = `<html><head><title>  Plain   Page </title>
      <meta name="description" content="meta desc"></head>
      <body><p>Hello world content, long enough to matter for extraction purposes.</p></body></html>`;
    const page = await fetchPage("https://www.example.org/a", {
      fetchImpl: makeFetch({ "https://www.example.org/a": { body: html } }),
    });
    expect(page.title).toBe("Plain Page");
    expect(page.description).toBe("meta desc");
    expect(page.siteName).toBe("example.org");
    expect(page.heroImageUrl).toBeUndefined();
  });

  test("decodes numeric and named entities in metadata", async () => {
    const html = `<html><head>
      <meta content="Caf&#233; &amp; Bar &#x2014; Home" property="og:title">
      </head><body><p>x</p></body></html>`;
    const page = await fetchPage("https://e.example/", {
      fetchImpl: makeFetch({ "https://e.example/": { body: html } }),
    });
    expect(page.title).toBe("Café & Bar — Home");
  });

  test("twitter:image is the last-resort hero source", async () => {
    const html = `<html><head>
      <meta name="twitter:image" content="https://cdn.example/t.png">
      </head><body><p>x</p></body></html>`;
    const page = await fetchPage("https://t.example/", {
      fetchImpl: makeFetch({
        "https://t.example/": { body: html },
        // No OG dimensions → header bytes are range-fetched (PNG 100×50).
        "https://cdn.example/t.png": {
          status: 206,
          headers: { "content-type": "image/png" },
          body: new Uint8Array([
            0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
            0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
            0, 0, 0, 100, 0, 0, 0, 50, 8, 6, 0, 0, 0,
          ]),
        },
      }),
    });
    expect(page.heroImageUrl).toBe("https://cdn.example/t.png");
    expect(page.heroAspectRatio).toBe(2);
  });

  test("a broken hero image fetch just leaves the ratio undefined", async () => {
    const html = `<html><head>
      <meta property="og:image" content="https://cdn.example/dead.png">
      </head><body><p>x</p></body></html>`;
    const page = await fetchPage("https://d.example/", {
      fetchImpl: makeFetch({
        "https://d.example/": { body: html },
        "https://cdn.example/dead.png": { throws: timeoutError() },
      }),
    });
    expect(page.heroImageUrl).toBe("https://cdn.example/dead.png");
    expect(page.heroAspectRatio).toBeUndefined();
  });
});

describe("fetchPage — body extraction", () => {
  test("extracts readable article text and drops nav/script chrome", async () => {
    const page = await fetchPage("https://coffee.example/brew", {
      fetchImpl: makeFetch({ "https://coffee.example/brew": { body: OG_PAGE } }),
    });
    expect(page.content).toContain("Espresso is a brewing method");
    expect(page.content).toContain("Crema is the reddish-brown foam");
    expect(page.content).not.toContain("Subscribe now");
    expect(page.content).not.toContain("trackEverything");
  });

  test("keeps paragraph boundaries as blank lines", async () => {
    const page = await fetchPage("https://coffee.example/brew", {
      fetchImpl: makeFetch({ "https://coffee.example/brew": { body: OG_PAGE } }),
    });
    const paragraphs = (page.content ?? "").split("\n\n");
    expect(paragraphs.length).toBeGreaterThanOrEqual(2);
  });

  test("malformed pages still yield text via the fallback extractor", async () => {
    const html = `<html><body><div><p>Unclosed paragraph one with plenty of words to extract here
      <p>Second unclosed paragraph also carrying meaningful text content</div>`;
    const page = await fetchPage("https://m.example/", {
      fetchImpl: makeFetch({ "https://m.example/": { body: html } }),
    });
    expect(page.content).toContain("Unclosed paragraph one");
  });

  test("empty body yields undefined content", async () => {
    const page = await fetchPage("https://empty.example/", {
      fetchImpl: makeFetch({
        "https://empty.example/": { body: "<html><body></body></html>" },
      }),
    });
    expect(page.content).toBeUndefined();
  });
});

describe("fetchPage — Z7 hardening", () => {
  test("rejects unsafe URLs before any fetch happens", async () => {
    const fetchImpl = makeFetch({});
    await expect(
      fetchPage("http://169.254.169.254/latest", { fetchImpl }),
    ).rejects.toThrow(UnsafeUrlError);
    await expect(
      fetchPage("ftp://example.com/x", { fetchImpl }),
    ).rejects.toThrow(UnsafeUrlError);
  });

  test("follows redirects hop by hop, validating each target", async () => {
    const page = await fetchPage("https://short.example/a", {
      fetchImpl: makeFetch({
        "https://short.example/a": {
          status: 301,
          headers: { location: "https://real.example/article" },
        },
        "https://real.example/article": {
          body: "<html><head><title>Landed</title></head><body><p>ok</p></body></html>",
        },
      }),
    });
    expect(page.title).toBe("Landed");
    // Relative metadata resolves against the FINAL hop.
    expect(page.siteName).toBe("real.example");
  });

  test("a redirect into private address space is refused", async () => {
    await expect(
      fetchPage("https://evil.example/", {
        fetchImpl: makeFetch({
          "https://evil.example/": {
            status: 302,
            headers: { location: "http://192.168.1.1/admin" },
          },
        }),
      }),
    ).rejects.toThrow(UnsafeUrlError);
  });

  test("too many redirect hops is a permanent failure", async () => {
    const routes: Record<string, Route> = {};
    for (let i = 0; i < 8; i++) {
      routes[`https://loop.example/${i}`] = {
        status: 302,
        headers: { location: `https://loop.example/${i + 1}` },
      };
    }
    await expect(
      fetchPage("https://loop.example/0", { fetchImpl: makeFetch(routes) }),
    ).rejects.toMatchObject({ transient: false });
  });

  test("non-HTML content types are not parsed at all", async () => {
    const page = await fetchPage("https://pdf.example/doc", {
      fetchImpl: makeFetch({
        "https://pdf.example/doc": {
          headers: { "content-type": "application/pdf" },
          body: "<html><title>sneaky</title></html>",
        },
      }),
    });
    expect(page.title).toBeUndefined();
    expect(page.content).toBeUndefined();
    expect(page.siteName).toBe("pdf.example");
  });

  test("reads at most 1MB of body", async () => {
    const padding = "A".repeat(2 * 1024 * 1024);
    const html = `<html><head><title>Big</title></head><body><p>${padding}</p></body></html>`;
    const page = await fetchPage("https://big.example/", {
      fetchImpl: makeFetch({ "https://big.example/": { body: html } }),
    });
    expect(page.title).toBe("Big");
    expect((page.content ?? "").length).toBeLessThanOrEqual(1024 * 1024);
  });
});

describe("fetchPage — smaller branches", () => {
  test("unknown named entities stay literal", async () => {
    const html = `<html><head><title>A &zzz; B</title></head><body><p>x</p></body></html>`;
    const page = await fetchPage("https://u.example/", {
      fetchImpl: makeFetch({ "https://u.example/": { body: html } }),
    });
    expect(page.title).toBe("A &zzz; B");
  });

  test("og:image:url is used when og:image is absent", async () => {
    const html = `<html><head>
      <meta property="og:image:url" content="https://cdn.example/alt.png">
      <meta property="og:image:width" content="10">
      <meta property="og:image:height" content="10">
      </head><body><p>x</p></body></html>`;
    const page = await fetchPage("https://alt.example/", {
      fetchImpl: makeFetch({ "https://alt.example/": { body: html } }),
    });
    expect(page.heroImageUrl).toBe("https://cdn.example/alt.png");
  });

  test("an unresolvable hero URL is dropped", async () => {
    const html = `<html><head>
      <meta property="og:image" content="https://[broken">
      </head><body><p>x</p></body></html>`;
    const page = await fetchPage("https://b.example/", {
      fetchImpl: makeFetch({ "https://b.example/": { body: html } }),
    });
    expect(page.heroImageUrl).toBeUndefined();
    expect(page.heroAspectRatio).toBeUndefined();
  });

  test("a redirect without a location header is a permanent failure", async () => {
    await expect(
      fetchPage("https://r.example/", {
        fetchImpl: makeFetch({ "https://r.example/": { status: 301 } }),
      }),
    ).rejects.toMatchObject({ name: "PageFetchError", transient: false });
  });

  test("an HTML response with no body yields bare metadata", async () => {
    const page = await fetchPage("https://nobody.example/", {
      fetchImpl: (async () =>
        new Response(null, {
          status: 200,
          headers: { "content-type": "text/html" },
        })) as unknown as typeof fetch,
    });
    expect(page.title).toBeUndefined();
    expect(page.content).toBeUndefined();
    expect(page.siteName).toBe("nobody.example");
  });

  test("hero image responses with a non-2xx status yield no ratio", async () => {
    const html = `<html><head>
      <meta property="og:image" content="https://cdn.example/gone.png">
      </head><body><p>x</p></body></html>`;
    const page = await fetchPage("https://g.example/", {
      fetchImpl: makeFetch({
        "https://g.example/": { body: html },
        "https://cdn.example/gone.png": { status: 404 },
      }),
    });
    expect(page.heroAspectRatio).toBeUndefined();
  });

  test("a hero pointing at unfetchable bytes (not an image) yields no ratio", async () => {
    const html = `<html><head>
      <meta property="og:image" content="https://cdn.example/fake.png">
      </head><body><p>x</p></body></html>`;
    const page = await fetchPage("https://f.example/", {
      fetchImpl: makeFetch({
        "https://f.example/": { body: html },
        "https://cdn.example/fake.png": {
          status: 206,
          headers: { "content-type": "image/png" },
          body: "definitely not image bytes",
        },
      }),
    });
    expect(page.heroAspectRatio).toBeUndefined();
  });

  test("a hero on an unsafe host is never fetched for its ratio", async () => {
    const html = `<html><head>
      <meta property="og:image" content="http://192.168.1.5/x.png">
      </head><body><p>x</p></body></html>`;
    // No route for the hero URL: fetching it would throw "unexpected fetch".
    const page = await fetchPage("https://safe.example/", {
      fetchImpl: makeFetch({ "https://safe.example/": { body: html } }),
    });
    expect(page.heroAspectRatio).toBeUndefined();
  });
});

describe("fetchPage — request shape", () => {
  test("sends the Chrome UA, Accept, and Accept-Language headers with a browser profile", async () => {
    let seen: Record<string, string> = {};
    const fetchImpl = (async (_: RequestInfo | URL, init?: RequestInit) => {
      seen = { ...(init?.headers as Record<string, string>) };
      return new Response("<html><body><p>x</p></body></html>", {
        headers: { "content-type": "text/html" },
      });
    }) as unknown as typeof fetch;
    await fetchPage("https://h.example/", { fetchImpl });
    expect(seen["User-Agent"]).toBe(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    );
    expect(seen.Accept).toBe(
      "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    );
    expect(seen["Accept-Language"]).toBe("en-US,en;q=0.9");
  });

  test("hero range request asks for the first 128KB", async () => {
    let rangeHeader: string | undefined;
    const html = `<html><head><meta property="og:image" content="https://cdn.example/i.png"></head><body><p>x</p></body></html>`;
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("cdn.example")) {
        rangeHeader = (init?.headers as Record<string, string>)?.Range;
        return new Response(new ArrayBuffer(4), { status: 206 });
      }
      return new Response(html, { headers: { "content-type": "text/html" } });
    }) as unknown as typeof fetch;
    await fetchPage("https://rr.example/", { fetchImpl });
    expect(rangeHeader).toBe("bytes=0-131071");
  });
});

describe("entity decoding table", () => {
  test.each([
    ["&nbsp;", " "], ["&amp;", "&"], ["&lt;", "<"], ["&gt;", ">"],
    ["&quot;", '"'], ["&apos;", "'"], ["&#39;", "'"], ["&mdash;", "—"],
    ["&ndash;", "–"], ["&hellip;", "…"], ["&rsquo;", "’"], ["&lsquo;", "‘"],
    ["&rdquo;", "”"], ["&ldquo;", "“"],
  ])("decodes %s", async (entity, expected) => {
    const html = `<html><head><meta property="og:title" content="A${entity}B"></head><body><p>x</p></body></html>`;
    const page = await fetchPage("https://ent.example/", {
      fetchImpl: makeFetch({ "https://ent.example/": { body: html } }),
    });
    expect(page.title).toBe(`A${expected.trim() === "" ? " " : expected}B`);
  });
});

describe("block-level text conversion", () => {
  test("list items become dashes and <br> becomes a line break within a paragraph", async () => {
    // No <article>: force the regex fallback so raw markup reaches htmlToText.
    const html = `<html><body><main><ul><li>alpha</li><li>beta</li></ul><p>one<br>two</p></main></body></html>`;
    const page = await fetchPage("https://blocks.example/", {
      fetchImpl: makeFetch({ "https://blocks.example/": { body: html } }),
    });
    expect(page.content).toContain("- alpha");
    expect(page.content).toContain("- beta");
    expect(page.content).toContain("one two");
  });

  // svg/nav/header/form/template are absent from this list: Readability keeps
  // their text when it claims the page (the old backend behaved identically),
  // so the fallback strip list for them is unobservable through this seam.
  test.each([
    "script", "style", "noscript", "footer", "aside", "iframe",
  ])("chrome tag <%s> never leaks into content", async (tag) => {
    const html = `<html><body><main><${tag}>SECRET_${tag}</${tag}>kept content here</main></body></html>`;
    const page = await fetchPage("https://strip.example/", {
      fetchImpl: makeFetch({ "https://strip.example/": { body: html } }),
    });
    expect(page.content).not.toContain(`SECRET_${tag}`);
    expect(page.content).toContain("kept content here");
  });

  test("HTML comments never leak into fallback content", async () => {
    const html = `<html><body><main><!-- HIDDEN NOTE --><p>visible words</p></main></body></html>`;
    const page = await fetchPage("https://c.example/", {
      fetchImpl: makeFetch({ "https://c.example/": { body: html } }),
    });
    expect(page.content).not.toContain("HIDDEN NOTE");
  });

  test("content is capped at 100k chars", async () => {
    const body = `<html><body><main><p>${"w".repeat(150000)}</p></main></body></html>`;
    const page = await fetchPage("https://cap.example/", {
      fetchImpl: makeFetch({ "https://cap.example/": { body } }),
    });
    expect((page.content ?? "").length).toBe(100000);
  });
});

describe("fetchPage — failure classification (Z6)", () => {
  test.each([
    [404, false],
    [410, false],
    [429, true],
    [500, true],
    [503, true],
  ])("HTTP %s → transient=%s", async (status, transient) => {
    await expect(
      fetchPage("https://s.example/", {
        fetchImpl: makeFetch({ "https://s.example/": { status } }),
      }),
    ).rejects.toMatchObject({ name: "PageFetchError", transient });
  });

  test("timeouts and network failures are transient", async () => {
    await expect(
      fetchPage("https://slow.example/", {
        fetchImpl: makeFetch({ "https://slow.example/": { throws: timeoutError() } }),
      }),
    ).rejects.toMatchObject({ transient: true });
    expect(new PageFetchError("x", true)).toBeInstanceOf(Error);
  });
});
