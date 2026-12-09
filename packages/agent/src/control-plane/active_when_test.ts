/**
 * Tests for control-plane/active-when — the gate here decides exactly as the
 * kernel's gate decides. The kernel's functions are imported and run beside
 * these on the same inputs, so a change on either side fails here.
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isActiveWhen as kernelIsActiveWhen, routeMatches as kernelRouteMatches } from "../agent-profile.ts";
import type { ActiveContext, ActiveWhen } from "./types.ts";
import { isActiveWhen, routeMatches } from "./active-when.ts";

const GATES: (ActiveWhen | null | undefined)[] = [
  null,
  undefined,
  {},
  { entityTypes: [] },
  { entityTypes: ["contact"] },
  { entityTypes: ["contact", "institution"] },
  { routes: ["/contacts"] },
  { routes: ["/contacts/"] },
  { routes: ["/contacts", "/programs"] },
  { channels: ["whatsapp"] },
  { channels: ["app_chat", "whatsapp"] },
  { entityTypes: ["contact"], routes: ["/contacts"], channels: ["whatsapp"] },
  { entityTypes: ["institution"], routes: ["/programs"], channels: ["app_chat"] },
];

const TURNS: ActiveContext[] = [
  {},
  { entityType: "contact", route: "/contacts", channel: "whatsapp" },
  { entityType: "contact", route: "/contacts/123", channel: "whatsapp" },
  { entityType: "contact", route: "/contacts-archive", channel: "app_chat" },
  { entityType: "institution", route: "/contacts", channel: "whatsapp" },
  { entityType: null, route: null, channel: null },
  { entityType: "contact", route: "/contact", channel: "email" },
];

Deno.test("active-when: same verdict as the kernel on every gate x turn", () => {
  let checked = 0;
  for (const gate of GATES) {
    for (const turn of TURNS) {
      assertEquals(
        isActiveWhen(gate, turn),
        kernelIsActiveWhen(gate, turn),
        `gate ${JSON.stringify(gate)} turn ${JSON.stringify(turn)}`,
      );
      checked++;
    }
  }
  assert(checked === GATES.length * TURNS.length);
  // and the known answers, so the parity cannot pass on a shared bug
  assertEquals(isActiveWhen({ channels: ["whatsapp"] }, { channel: "app_chat" }), false);
  assertEquals(isActiveWhen({ routes: ["/contacts"] }, { route: "/contacts-archive" }), false);
  assertEquals(isActiveWhen({ routes: ["/contacts"] }, { route: "/contacts/123" }), true);
  assertEquals(isActiveWhen({}, { channel: "app_chat" }), true);
  // AND across dimensions: one dimension matches, the other does not
  assertEquals(isActiveWhen({ entityTypes: ["contact"], channels: ["whatsapp"] }, { entityType: "contact", channel: "app_chat" }), false);
});

Deno.test("active-when: routeMatches, same as the kernel and as documented", () => {
  const cases: [string, string][] = [
    ["/contacts", "/contacts"],
    ["/contacts", "/contacts/123"],
    ["/contacts", "/contacts-archive"],
    ["/contacts", "/contact"],
    ["/contacts/", "/contacts"],
    ["/contacts/", "/contacts/5"],
    ["/", "/anything"],
    ["", "/contacts"],
    ["/a/b", "/a/b/c"],
    ["/a/b", "/a/bc"],
  ];
  for (const [pattern, path] of cases) {
    assertEquals(routeMatches(pattern, path), kernelRouteMatches(pattern, path), `${pattern} ~ ${path}`);
  }
  assertEquals(routeMatches("/contacts/", "/contacts"), true);
  assertEquals(routeMatches("/", "/anything"), false, "a bare slash never matches");
});
