import { describe, expect, test } from "vitest";
import { INTENT_KINDS, sanitizeIntents } from "./intents";

const intent = (kind: string, label = "Label", value = "value") => ({
  kind,
  label,
  value,
});

describe("sanitizeIntents", () => {
  test("undefined and empty input produce an empty list", () => {
    expect(sanitizeIntents(undefined)).toEqual([]);
    expect(sanitizeIntents([])).toEqual([]);
  });

  test("the kind catalog is the closed 8-member set", () => {
    expect([...INTENT_KINDS]).toEqual([
      "open_url",
      "copy",
      "web_search",
      "open_maps",
      "call",
      "email",
      "message",
      "add_event",
    ]);
  });

  test("unknown kinds are dropped, valid ones survive", () => {
    expect(
      sanitizeIntents([
        intent("teleport", "Go", "somewhere"),
        intent("copy", "Copy code", "ABC-123"),
      ]),
    ).toEqual([{ kind: "copy", label: "Copy code", value: "ABC-123" }]);
  });

  test("label and value are trimmed; empties are dropped", () => {
    expect(
      sanitizeIntents([
        intent("copy", "  Copy  ", "  text  "),
        intent("copy", "   ", "x"),
        intent("web_search", "Search", "   "),
      ]),
    ).toEqual([{ kind: "copy", label: "Copy", value: "text" }]);
  });

  test("labels are cut to 40 characters", () => {
    const long = "x".repeat(60);
    const [result] = sanitizeIntents([intent("copy", long, "v")]);
    expect(result?.label).toBe("x".repeat(40));
  });

  test("open_url requires an http(s) payload", () => {
    expect(
      sanitizeIntents([
        intent("open_url", "Open", "https://x.com/foo"),
        intent("open_url", "Open", "HTTP://caps.example.com"),
        intent("open_url", "Open", "x.com/foo"),
        intent("open_url", "Open", "javascript:alert(1)"),
      ]),
    ).toEqual([
      { kind: "open_url", label: "Open", value: "https://x.com/foo" },
      { kind: "open_url", label: "Open", value: "HTTP://caps.example.com" },
    ]);
  });

  test("email requires an @; call/message require a digit", () => {
    expect(
      sanitizeIntents([
        intent("email", "Email", "not-an-email"),
        intent("email", "Email", "a@b.co"),
        intent("call", "Call", "no digits"),
        intent("call", "Call", "+1 555 0100"),
        intent("message", "Text", "nope"),
        intent("message", "Text", "5550100"),
      ]),
    ).toEqual([
      { kind: "email", label: "Email", value: "a@b.co" },
      { kind: "call", label: "Call", value: "+1 555 0100" },
      { kind: "message", label: "Text", value: "5550100" },
    ]);
  });

  test("web_search / open_maps / copy / add_event accept any nonempty payload", () => {
    const kinds = ["web_search", "open_maps", "copy", "add_event"];
    expect(sanitizeIntents(kinds.map((k) => intent(k)))).toHaveLength(4);
  });

  test("duplicates (same kind + case-insensitive value) collapse to the first", () => {
    expect(
      sanitizeIntents([
        intent("copy", "First", "Hello"),
        intent("copy", "Second", "hello"),
        intent("web_search", "Other kind same value", "Hello"),
      ]),
    ).toEqual([
      { kind: "copy", label: "First", value: "Hello" },
      { kind: "web_search", label: "Other kind same value", value: "Hello" },
    ]);
  });

  test("output is capped at 5", () => {
    const many = Array.from({ length: 9 }, (_, i) =>
      intent("copy", `L${i}`, `v${i}`),
    );
    expect(sanitizeIntents(many)).toHaveLength(5);
  });
});
