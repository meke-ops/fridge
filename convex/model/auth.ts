import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";

/**
 * Returns the authenticated user's stable id (Clerk `sub`), or throws.
 * Every public function derives its userId from this — never from an
 * argument. `subject` (not `tokenIdentifier`) is deliberate: it is the id
 * format the previous backend keyed rows by, and the contract preserves it.
 */
export async function requireUserId(
  ctx: QueryCtx | MutationCtx | ActionCtx,
): Promise<string> {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) {
    throw new Error("Not authenticated");
  }
  return identity.subject;
}
