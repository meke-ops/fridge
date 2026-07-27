import { afterEach, describe, expect, test, vi } from "vitest";
import { logError, logEvent } from "./log";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("structured logging", () => {
  test("logEvent emits one parseable JSON line", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    logEvent({ fn: "processItem", phase: "start", itemId: "i1", ms: 12 });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(spy.mock.calls[0]?.[0] as string)).toEqual({
      fn: "processItem",
      phase: "start",
      itemId: "i1",
      ms: 12,
    });
  });

  test("logError appends the error message and uses console.error", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logError({ fn: "processItem", phase: "classify" }, new Error("boom"));
    const parsed = JSON.parse(spy.mock.calls[0]?.[0] as string);
    expect(parsed.error).toBe("boom");
  });

  test("logError stringifies non-Error values", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logError({ fn: "x", phase: "y" }, "raw failure");
    expect(JSON.parse(spy.mock.calls[0]?.[0] as string).error).toBe(
      "raw failure",
    );
  });
});
