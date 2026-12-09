/**
 * ext-http write classification tests (2026-11-14).
 *
 * A non-read-only http tool whose method mutates (POST/PUT/PATCH/DELETE) is
 * WRITE-classified into the approval gate's set (fail-safe: card under
 * confirm_writes); GET and read_only=1 stay ungated. Registration rides the
 * keys ACTUALLY contributed (dedupe-suffixed included), and an empty/GET-only
 * toolset clears stale keys.
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

// Import the contributor's side effects (registerToolsetContributor) + the
// classification read, in that order.
import "./ext-http.ts";
import { getWriteClassifiedToolNames } from "./kernel/consumer-config.ts";
import type { AgentHttpToolRef, AgentProfile } from "./agent-profile.ts";
import type { ToolsetContributor } from "./toolset-registry.ts";

const httpRef = (over: Partial<AgentHttpToolRef>): AgentHttpToolRef => ({
  id: "xt-1",
  slug: "probe",
  description: null,
  method: "POST",
  url_template: "https://example.test/ping",
  headers_template: null,
  body_template: null,
  auth_mode: "none",
  auth_secret_name: null,
  auth_header_name: null,
  timeout_ms: 10_000,
  is_active: true,
  read_only: false,
  ...over,
});

const profileWith = (http_tools: AgentHttpToolRef[]): AgentProfile =>
  ({ http_tools }) as unknown as AgentProfile;

// The contributor registered itself as a module side effect; grab it through
// the registry array to call contribute() directly.
async function contributeWith(http_tools: AgentHttpToolRef[]) {
  const { TOOLSET_CONTRIBUTORS } = await import("./toolset-registry.ts");
  const extHttp = TOOLSET_CONTRIBUTORS.find((c) => c.id === "ext-http") as ToolsetContributor;
  return await extHttp.contribute({
    ctx: { token: "" } as never,
    profile: profileWith(http_tools),
    subjectContactId: null,
  });
}

Deno.test("ext-http: POST non-read-only tool registers as write-classified", async () => {
  await contributeWith([httpRef({ slug: "file_note", method: "POST", read_only: false })]);
  assertEquals(getWriteClassifiedToolNames().has("ext_http_file_note"), true);
});

Deno.test("ext-http: GET and read_only tools stay ungated", async () => {
  await contributeWith([
    httpRef({ id: "xt-g", slug: "fetch_it", method: "GET", read_only: false }),
    httpRef({ id: "xt-r", slug: "safe_post", method: "POST", read_only: true }),
  ]);
  const writes = getWriteClassifiedToolNames();
  assertEquals(writes.has("ext_http_fetch_it"), false);
  assertEquals(writes.has("ext_http_safe_post"), false);
});

Deno.test("ext-http: an empty toolset clears stale write keys", async () => {
  await contributeWith([httpRef({ slug: "file_note", method: "POST" })]);
  assertEquals(getWriteClassifiedToolNames().has("ext_http_file_note"), true);
  await contributeWith([]);
  assertEquals(getWriteClassifiedToolNames().has("ext_http_file_note"), false);
});
