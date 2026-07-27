import { describe, expect, test } from "vitest";
import type { QueryCtx } from "../_generated/server";
import { requireUserId } from "./auth";

const ctxWithIdentity = (identity: { subject: string } | null) =>
  ({
    auth: { getUserIdentity: async () => identity },
  }) as unknown as QueryCtx;

describe("requireUserId", () => {
  test("returns the identity subject", async () => {
    await expect(
      requireUserId(ctxWithIdentity({ subject: "user_123" })),
    ).resolves.toBe("user_123");
  });

  test("throws when unauthenticated", async () => {
    await expect(requireUserId(ctxWithIdentity(null))).rejects.toThrow(
      "Not authenticated",
    );
  });
});
