# Frontagent on Study in USA

On December 6, 2026, Cloudflare promoted source revision `d9d293fce35c761d63f92db20acfe124c0b482c9` to 100% of Study in USA traffic. The new version is `c3b44433-2fb7-4267-8ada-b5da0b643b59`. The previous serving version was `082decd6-4c4a-4ab9-b459-5eeb4dc2d5f0`. Both versions had the same 22 bindings and runtime configuration.

## Using the release

- **Workspace Agent.** A self-hosted workspace without a saved model preference selects local Qwen3.5-0.8B Q4_K_M, wllama, direct answers and 4K. The chat offers ordinary Zig, experimental Zig fast 256, 4K/8K/32K context, optional reasoning and the last completed inference’s token usage. Reasoning allows up to 1,024 generated tokens; direct answers allow 256. Explicit remote model choices are retained.
- **Tools.** The agent accepts registered callbacks and can make up to two tool calls in a turn. The workspace exposes the device clock. The inventory checkbox additionally allows reading the authenticated workspace’s edge engine names, providers and active state.
- **Published apps.** In Edge Inspector → Agent Profiles, configure the public visitor instructions and clock permission, then copy the iframe into the published app. Embeds contain a snapshot of these public fields. Updating an existing embed requires replacing it. The visitor runtime downloads the public model directly and has a separate tool list from Workspace Agent. [Visitor chat](https://study-in-usa-frontbase.frontbase.workers.dev/frontbase-admin/frontagent/visitor.html)
- **Independent installation.** Download the package and run `npm install ./frontbase-frontagent-0.1.0.tgz`. Serve its `dist/` directory together, including worker and WASM assets. The verified SHA-256 is `14ff1534a1f4733123e1973a05fff23822dd402ad231c074835dbd9b874def8b`. The release uses the instance-hosted archive. [Download the npm package](https://study-in-usa-frontbase.frontbase.workers.dev/frontbase-admin/frontagent/frontbase-frontagent-0.1.0.tgz) · [SDK example](../../packages/frontagent/README.md)

## Verification

The merged production build streamed `L → LANT → LANTERN` through ordinary Zig, fast Zig and ordinary Zig again on six CPU threads with one model load. The standalone wllama build also streamed the word. In a separate browser test Qwen called a host-provided lookup exactly once and streamed its returned code `AZURITE-47`. The original single-thread oracle matched all 12 reference decisions on the merged Zig binary.

All 39 focused browser-agent and sign-out tests passed, including a regression that alternates ordinary and fast arithmetic between two cached chats. Workspace type checks, the recursive build, the host smoke suite, staged console verification, authenticated weight-range/credential isolation and workspace model routing tests passed. The existing full Worker size advisory is 1,028.7 KiB gzipped against a 1,024 KiB target. The parallel branch reported a separate cache-URL fixture mutation failure. This integration did not change that fixture.

At zero traffic the published visitor chat answered `LANTERN` in an anonymous Chrome session after downloading Qwen from Hugging Face. English and Arabic homepages and health returned 200 on the previous and candidate versions. After promotion, normal traffic served the expected console, isolated inference frame, 23 matching inference assets, SDK, visitor page and npm tarball. Anonymous requests to the workspace weight route returned 401. On the operator machine npm rejects remote tarball installation. The archive downloaded from production matched its SHA-256 and installed and imported successfully offline.

## Performance handoff

The parallel branch’s two-tab measurements used a local production build with synthetic inventory. Returning to chat A after B saved 84.50 seconds on wllama and 154.34 seconds on ordinary Zig versus replaying 2,048 tokens. The sharing unit is one authenticated scope and engine. The elected hosting tab’s exit can require a reload. Zig’s arithmetic mode belongs to the checkpoint identity. Matching prefixes across arithmetic modes are recomputed. [Two-tab measurements and limitations](workspace-agent-two-tab-20261206.md)

For the next kernel investigation, profile the largest remaining cost in prefill and decode independently. Repeat the warm date-prompt comparison at 4K and six threads, counterbalance engine order, and compare next-token choices on identical prefixes. The saved comparison recorded fast Zig at 15.11/6.90 tok/s and Tesseracted at 22.26/10.95 tok/s for prefill/decode. [Previous timing and token evidence](workspace-agent-zig-fast256-20261206.md)
