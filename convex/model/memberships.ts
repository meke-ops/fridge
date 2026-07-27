import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * The single write path for spaceItems rows (Z1) and the transactional
 * maintenance of the spaces.savedCount / suggestedCount denormalization (Z2).
 * Every code path that creates, flips, or removes a membership goes through
 * upsertMembership / deleteMembershipRow — nothing else may write the table,
 * so a duplicate (itemId, spaceId) row and a drifted counter are both
 * impossible by construction.
 */

export type MembershipStatus = "suggested" | "saved" | "dismissed";

/** Rows written before the suggestion model existed have no status — they
 * were real memberships, so they read as "saved". */
export function effectiveStatus(row: Doc<"spaceItems">): MembershipStatus {
  return row.status ?? "saved";
}

/** The single membership row joining an item to a space, if any (Z1: unique
 * read off the composite index). */
export async function getMembership(
  ctx: QueryCtx,
  itemId: Id<"items">,
  spaceId: Id<"spaces">,
): Promise<Doc<"spaceItems"> | null> {
  return await ctx.db
    .query("spaceItems")
    .withIndex("by_item_space", (q) =>
      q.eq("itemId", itemId).eq("spaceId", spaceId),
    )
    .unique();
}

function countsOf(status: MembershipStatus): {
  saved: number;
  suggested: number;
} {
  return {
    saved: status === "saved" ? 1 : 0,
    suggested: status === "suggested" ? 1 : 0,
  };
}

async function adjustCounters(
  ctx: MutationCtx,
  spaceId: Id<"spaces">,
  savedDelta: number,
  suggestedDelta: number,
): Promise<void> {
  if (savedDelta === 0 && suggestedDelta === 0) {
    return;
  }
  const space = await ctx.db.get(spaceId);
  if (space === null) {
    return;
  }
  await ctx.db.patch(spaceId, {
    savedCount: space.savedCount + savedDelta,
    suggestedCount: space.suggestedCount + suggestedDelta,
  });
}

export type UpsertOutcome = "inserted" | "updated" | "unchanged";

/**
 * Create or flip the one membership row for (item, space), keeping the
 * counters in the same transaction. Authorization and status-machine guards
 * (e.g. "the pipeline may only touch suggested rows") belong to callers —
 * this helper guarantees uniqueness and counter integrity, nothing more.
 */
export async function upsertMembership(
  ctx: MutationCtx,
  args: {
    userId: string;
    itemId: Id<"items">;
    spaceId: Id<"spaces">;
    status: MembershipStatus;
  },
): Promise<UpsertOutcome> {
  const existing = await getMembership(ctx, args.itemId, args.spaceId);
  const next = countsOf(args.status);
  if (existing === null) {
    await ctx.db.insert("spaceItems", {
      userId: args.userId,
      spaceId: args.spaceId,
      itemId: args.itemId,
      status: args.status,
    });
    await adjustCounters(ctx, args.spaceId, next.saved, next.suggested);
    return "inserted";
  }
  const current = countsOf(effectiveStatus(existing));
  if (effectiveStatus(existing) === args.status) {
    return "unchanged";
  }
  await ctx.db.patch(existing._id, { status: args.status });
  await adjustCounters(
    ctx,
    args.spaceId,
    next.saved - current.saved,
    next.suggested - current.suggested,
  );
  return "updated";
}

/** Remove a membership row and release its counter contribution. */
export async function deleteMembershipRow(
  ctx: MutationCtx,
  row: Doc<"spaceItems">,
): Promise<void> {
  const { saved, suggested } = countsOf(effectiveStatus(row));
  await ctx.db.delete(row._id);
  await adjustCounters(ctx, row.spaceId, -saved, -suggested);
}
