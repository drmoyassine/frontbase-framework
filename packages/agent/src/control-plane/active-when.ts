/**
 * control-plane/active-when — the context gate, evaluated exactly as the
 * kernel evaluates it (`agent-profile.ts`: routeMatches + isActiveWhen).
 *
 * Copied verbatim rather than imported: `agent-profile.ts` carries `npm:`
 * specifiers and this folder must run anywhere. `active_when_test.ts` pins
 * the two implementations to the same verdict, so a change on either side
 * fails there first.
 */
import type { ActiveContext, ActiveWhen } from "./types.ts";

/**
 * Segment-prefix route match: pattern "/contacts" matches "/contacts" and
 * "/contacts/123" but NOT "/contacts-archive" or "/contact". A pattern already
 * ending in "/" matches paths under it ("" never matches).
 */
export function routeMatches(pattern: string, path: string): boolean {
  if (!pattern || !path) return false;
  // Normalize a trailing "/" on the pattern so "/programs/" still matches the
  // bare "/programs" route (admins type both; the app never emits trailing /).
  const base = pattern.length > 1 && pattern.endsWith("/") ? pattern.slice(0, -1) : pattern;
  return path === base || path.startsWith(base + "/");
}

/** Pure predicate: does this gate admit the current turn? Null gate = yes. */
export function isActiveWhen(when: ActiveWhen | null | undefined, ctx: ActiveContext): boolean {
  if (!when) return true;
  const { entityTypes, routes, channels } = when;
  if (entityTypes?.length && !(ctx.entityType && entityTypes.includes(ctx.entityType))) return false;
  if (routes?.length && !(ctx.route && routes.some((r) => typeof r === "string" && routeMatches(r, ctx.route as string)))) return false;
  if (channels?.length && !(ctx.channel && channels.includes(ctx.channel))) return false;
  return true;
}
