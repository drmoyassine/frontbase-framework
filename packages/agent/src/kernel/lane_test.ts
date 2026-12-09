// Unit tests for the typed lane rule (0.4.8, systemic fix #7): uuid thread
// keys are interactive, every pseudo key is headless. The regex is
// byte-identical to the app's shipped UUID_THREAD_RE (crm-tools/send-email.ts)
// so app surfaces can swap to isInteractiveThreadKey with zero behavior
// change — these cases mirror that suite's expectations.
// Run: deno task test (from core/)
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isInteractiveThreadKey, laneFromThreadKey, UUID_KEY_RE, type Lane } from "./lane.ts";

Deno.test("isInteractiveThreadKey: uuid v4 keys pass, pseudo/channel/numeric keys fail", () => {
  // The shape real interactive threads carry: agent_threads.id uuids (v4).
  assertEquals(isInteractiveThreadKey(crypto.randomUUID()), true);
  assertEquals(isInteractiveThreadKey("b36de72a-6d9f-436a-b4cc-a5e3ff04efcd"), true);
  // Case-insensitive (Postgres uuid output can be uppercase).
  assertEquals(isInteractiveThreadKey("B36DE72A-6D9F-436A-B4CC-A5E3FF04EFCD"), true);
  // Headless pseudo keys — the tasks-runner, the WhatsApp shadow lane, and
  // bare numeric channel keys.
  assertEquals(isInteractiveThreadKey("task-243006"), false);
  assertEquals(isInteractiveThreadKey("task-243781"), false);
  assertEquals(isInteractiveThreadKey("shadow-wa-2658"), false);
  assertEquals(isInteractiveThreadKey("4242"), false);
  // The composite fallback key ("<profile id>:<contact id>:active").
  assertEquals(isInteractiveThreadKey("kareem:42:active"), false);
  // Absent thread → headless, never a crash.
  assertEquals(isInteractiveThreadKey(""), false);
  assertEquals(isInteractiveThreadKey(null), false);
  assertEquals(isInteractiveThreadKey(undefined), false);
  // Near-miss shapes must not pass: short last group, added prefix/suffix.
  assertEquals(isInteractiveThreadKey("b36de72a-6d9f-436a-b4cc-a5e3ff04efc"), false);
  assertEquals(isInteractiveThreadKey("xb36de72a-6d9f-436a-b4cc-a5e3ff04efcd"), false);
  assertEquals(isInteractiveThreadKey("b36de72a-6d9f-436a-b4cc-a5e3ff04efcdx"), false);
});

Deno.test("laneFromThreadKey: uuid → interactive, everything else → headless", () => {
  const uuid = crypto.randomUUID();
  const lanes: Lane[] = [
    laneFromThreadKey(uuid),
    laneFromThreadKey("task-243006"),
    laneFromThreadKey(null),
    laneFromThreadKey(undefined),
  ];
  assertEquals(lanes[0], "interactive");
  assertEquals([lanes[1], lanes[2], lanes[3]], ["headless", "headless", "headless"]);
  // The derivation is exactly the predicate — no second rule to drift.
  assertEquals(laneFromThreadKey("shadow-wa-2658"), isInteractiveThreadKey("shadow-wa-2658") ? "interactive" : "headless");
});

Deno.test("UUID_KEY_RE: the exported shape check (also the uuid-column storability rule)", () => {
  assertEquals(UUID_KEY_RE.test("0e28db3d-9623-4198-ad8e-c960acbf36eb"), true);
  assertEquals(UUID_KEY_RE.test("fallback"), false, "the fallback profile id is never storable in a uuid column");
  assertEquals(UUID_KEY_RE.source, "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", "i");
});
