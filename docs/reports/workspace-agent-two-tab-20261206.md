# Workspace Agent cross-tab inference

Qwen3.5-0.8B Q4_K_M ran locally in Chrome. Each engine has its own results below. The browser runs use a production-built console and synthetic authenticated workspace data.

Both tabs used the same disposable Chrome profile on this computer. Timed trials and streaming lifecycle tests used installed Chrome in headless mode with GPU disabled. The first-message edit and regenerate regressions also ran in visible Chrome windows. The GGUF contained 532,517,120 bytes and its SHA-256 was `bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517`.

11th Gen Intel(R) Core(TM) i7-1165G7 @ 2.80GHz · Chrome 158.0.8127.91

| Engine | Alternating chats · A / B reused tokens | Switch and cancellation suite | 2K first-token time saved in same chat | 2K first-token time saved after other tab |
|---|---|---|---|---|
| wllama | Pass · 57 / 56 | Pass | 86.25 s faster (98.7%) | 84.50 s faster (96.7%) |
| Zig | Pass · 54 / 53 | Pass | 154.12 s faster (98.2%) | 154.34 s faster (98.3%) |

Time saved compares median submit-to-first-render latency with a fresh chat replay of the same transcript and resident model. A complete comparison requires three validated repeats for each condition.

A SharedWorker routes each chat over a private port and serializes requests for the same engine within the authenticated workspace. wllama keeps one active native slot and one inactive conversation snapshot. Zig keeps two conversation checkpoints with a shared, capped pool of KV pages. Both can discard a cached prefix and replay the visible transcript under memory pressure. Changing engine in one tab leaves the other tab’s lease active.

The single-load measurements use the same model and runtime configuration in both tabs. wllama's model configuration includes context size, thread count and batch size. Changing it reloads the native context and clears saved conversations.

## Correctness and routing

**wllama cancellation.** queued reply empty. active stream stopped after 19 updates (target 19). survivor after requester tab closed mid-stream answered 'LANTERN'. cumulative native loads went from 2 to 3. [ui-switch-wllama.json](workspace-agent-two-tab-20261206-data/ui-switch-wllama.json)

**Zig cancellation.** queued reply empty. active stream stopped after 19 updates (target 19). survivor after requester tab closed mid-stream answered 'LANTERN'. cumulative native loads went from 2 to 3. [ui-switch-zig.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-switch-zig.json)

| Engine | Chat | Isolated-reference replay | Output IDs | Reused | Newly evaluated | Reply | Evidence |
|---|---|---|---|---|---|---|---|
| wllama | A2 | Pass | 43, 2731, 13267, 248046 | 57 | 31 | LANTERN | [ui-isolation-wllama.json](workspace-agent-two-tab-20261206-data/ui-isolation-wllama.json) |
| wllama | B2 | Pass | 842, 20279, 248046 | 56 | 30 | ORBIT | [ui-isolation-wllama.json](workspace-agent-two-tab-20261206-data/ui-isolation-wllama.json) |
| Zig | A2 | Pass | 43, 2731, 13267 | 54 | 34 | LANTERN | [ui-isolation-zig.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-isolation-zig.json) |
| Zig | B2 | Pass | 842, 20279 | 53 | 33 | ORBIT | [ui-isolation-zig.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-isolation-zig.json) |

Token-ID equality compares each engine with its own isolated replay. wllama includes its sampled end-of-turn token in this trace. Zig reports the IDs of emitted content separately from its stop decision.

| Original engine | Full switch suite | B long reply IDs vs reference | B terminal completions | New engine queue ms | New engine first render ms | Dispatched before B finished | Evidence |
|---|---|---|---|---|---|---|---|
| wllama | Pass | Pass | 1 | 0.40 | 19,708.7 | Yes | [ui-switch-wllama.json](workspace-agent-two-tab-20261206-data/ui-switch-wllama.json) |
| Zig | Pass | Pass | 1 | 0.30 | 16,596.0 | Yes | [ui-switch-zig.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-switch-zig.json) |

## Warm 2K prompt performance

The prompt, greedy settings, six-thread count and 4,096-token window stay fixed within each engine. Fresh clears the chat state while weights remain resident. Uninterrupted follows the seed immediately. Interleaved inserts a turn from another tab. Numbers are the median (minimum–maximum) of validated rounds.

| Engine | Condition | Trials | Logical prompt tokens | Reused tokens | Evaluated tokens | First rendered token s | Broker queue ms | Engine prefill ms | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| wllama | fresh | 3/3 | 2,048 (2,048–2,048) | 0 (0–0) | 2,048 (2,048–2,048) | 87.36 (76.03–90.44) | 0.00 (0.00–0.00) | 87,333.2 (75,994.3–90,401.2) | [2k-controlled-wllama.json](workspace-agent-two-tab-20261206-data/2k-controlled-wllama.json) |
| wllama | uninterrupted | 3/3 | 2,048 (2,048–2,048) | 2,026 (2,026–2,026) | 22 (22–22) | 1.12 (1.06–1.16) | 0.00 (0.00–0.00) | 1,082.4 (1,029.3–1,124.6) | [2k-controlled-wllama.json](workspace-agent-two-tab-20261206-data/2k-controlled-wllama.json) |
| wllama | interleaved | 3/3 | 2,048 (2,048–2,048) | 2,026 (2,026–2,026) | 22 (22–22) | 2.86 (2.79–3.15) | 0.00 (0.00–0.00) | 1,102.7 (973.0–1,170.1) | [2k-controlled-wllama.json](workspace-agent-two-tab-20261206-data/2k-controlled-wllama.json) |
| Zig | fresh | 3/3 | 2,048 (2,048–2,048) | 0 (0–0) | 2,048 (2,048–2,048) | 156.94 (151.91–161.87) | 0.00 (0.00–0.00) | 156,924.4 (151,889.9–161,842.0) | [2k-controlled-zig.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/2k-controlled-zig.json) |
| Zig | uninterrupted | 3/3 | 2,048 (2,048–2,048) | 2,023 (2,023–2,023) | 25 (25–25) | 2.82 (2.53–3.13) | 0.00 (0.00–0.00) | 2,795.4 (2,508.8–3,106.6) | [2k-controlled-zig.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/2k-controlled-zig.json) |
| Zig | interleaved | 3/3 | 2,048 (2,048–2,048) | 2,023 (2,023–2,023) | 25 (25–25) | 2.60 (2.60–3.47) | 0.00 (0.00–0.00) | 2,578.3 (2,572.4–3,433.5) | [2k-controlled-zig.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/2k-controlled-zig.json) |

| Engine | Condition | Evaluated prefill tok/s | Decode steps | Decode ms | Decode tok/s | Model loads so far |
|---|---|---|---|---|---|---|
| wllama | fresh | 23.5 (22.7–26.9) | 2 (2–2) | 92.5 (82.0–114.1) | 10.8 (8.8–12.2) | 1 (1–1) |
| wllama | uninterrupted | 20.3 (19.6–21.4) | 2 (2–2) | 76.3 (73.4–77.0) | 13.1 (13.0–13.6) | 1 (1–1) |
| wllama | interleaved | 20.0 (18.8–22.6) | 2 (2–2) | 78.5 (72.8–84.3) | 12.7 (11.9–13.7) | 1 (1–1) |
| Zig | fresh | 13.1 (12.7–13.5) | 1 (1–1) | 174.1 (169.2–199.6) | 5.7 (5.0–5.9) | 1 (1–1) |
| Zig | uninterrupted | 8.9 (8.0–10.0) | 1 (1–1) | 168.2 (163.4–214.8) | 5.9 (4.7–6.1) | 1 (1–1) |
| Zig | interleaved | 9.7 (7.3–9.7) | 1 (1–1) | 165.7 (162.5–218.8) | 6.0 (4.6–6.2) | 1 (1–1) |

Submit-to-first-token uses the browser clock from the form submit to the first nonempty assistant text in the DOM. The SharedWorker directly times enqueue to dispatch. wllama reports llama.cpp prompt and decode counters. Zig times prefill and decode separately in its inference worker around the WASM calls. Zig newly evaluated tokens are the template length less the restored checkpoint length. Per-trial throughput divides work by elapsed time. First-token wall time includes cache restoration and UI rendering.

Returning to A after B used wllama's in-memory native slot snapshot. Its median size was 100.92 MiB. The median elapsed time inside the restore call was 0.60 s. The individual save and restore calls for both conversations are in the raw trials.

### Effect of a growing second chat

An initial wllama run restored the same A transcript but let B accumulate turns. Saving B became more expensive. The main comparison resets B to the same starting history, and checks its exact template input hash in every interleaved trial. [2k-wllama.json](workspace-agent-two-tab-20261206-data/2k-wllama.json)

| Pilot round | B snapshot saved, MiB | A snapshot restored, MiB | First visible token, s |
|---|---|---|---|
| 1 | 116.42 | 100.92 | 2.65 |
| 2 | 155.19 | 100.92 | 3.53 |
| 3 | 193.95 | 100.92 | 10.29 |

## Weights, cache pages and invalidation

| Engine | Two overlapping cold chats | Model load events | Native allocations observed | Weight buffer MiB | Counter | Evidence |
|---|---|---|---|---|---|---|
| wllama | Pass | 1 | 1 | 497.39 | Native CPU model buffer log | [ui-memory-wllama-cold.json](workspace-agent-two-tab-20261206-data/ui-memory-wllama-cold.json) |
| Zig | Pass | 1 | 1 | 497.39 | Zig native tensor bytes | [ui-memory-zig-v2.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-memory-zig-v2.json) |

| Cold run | SharedWorker broker ID | Model runtime ID | Compute threads observed |
|---|---|---|---|
| wllama | e843b511-8e3a-4a50-a8ef-1783015081e4 | a3758f86-9572-4205-a3a9-7df8f5270916 | 6 |
| Zig | a63babb4-e08f-4a89-ba81-a66723fb0ab6 | de95cb27-4957-47d1-8255-5a30cf47debd | 6 |

The cold traces contain the two request ports, shared broker realm ID, native runtime realm ID and Chrome worker targets. wllama reports its CPU tensor buffer rounded to 0.01 MiB. Zig exposes its model-region count and byte sum. Zig's logical live KV bytes are consumed positions multiplied by 24,576 bytes. Owned KV bytes are the allocated page count multiplied by the native page size. WASM heap high-water is the directly observed linear-memory buffer length. Whole-browser RSS, transient copies during initial loading and per-thread CPU utilization were unmeasured.

| Engine | Check | Result | Reused tokens | Evidence |
|---|---|---|---|---|
| wllama | Edited earlier turn | Pass | 28 | [ui-memory-wllama-chat.json](workspace-agent-two-tab-20261206-data/ui-memory-wllama-chat.json) |
| wllama | Regenerate | Pass | 45 | [ui-memory-wllama-chat.json](workspace-agent-two-tab-20261206-data/ui-memory-wllama-chat.json) |
| wllama | Changed system inventory | Pass | 17 | [ui-memory-wllama-chat.json](workspace-agent-two-tab-20261206-data/ui-memory-wllama-chat.json) |
| wllama | Different authenticated workspace | Pass | 0 | [ui-memory-wllama-chat.json](workspace-agent-two-tab-20261206-data/ui-memory-wllama-chat.json) |
| wllama | Account-menu logout | Pass | — | [ui-memory-wllama-chat.json](workspace-agent-two-tab-20261206-data/ui-memory-wllama-chat.json) |
| wllama | Updated inventory records with inventory still enabled | Pass | 0 | [ui-inventory-wllama.json](workspace-agent-two-tab-20261206-data/ui-inventory-wllama.json) |
| wllama | Logout in A during B's active stream, then sign back in | Pass | 0 | [ui-signout-wllama.json](workspace-agent-two-tab-20261206-data/ui-signout-wllama.json) |
| wllama | Edit the first of two turns and regenerate the truncated history | Pass | 28 | [ui-edit-branch-wllama.json](workspace-agent-two-tab-20261206-data/ui-edit-branch-wllama.json) |
| Zig | Edited earlier turn | Pass | 0 | [ui-memory-zig-v2.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-memory-zig-v2.json) |
| Zig | Regenerate | Pass | 42 | [ui-memory-zig-v2.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-memory-zig-v2.json) |
| Zig | Changed system inventory | Pass | 0 | [ui-memory-zig-v2.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-memory-zig-v2.json) |
| Zig | Different authenticated workspace | Pass | 0 | [ui-memory-zig-v2.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-memory-zig-v2.json) |
| Zig | Account-menu logout | Pass | — | [ui-memory-zig-v2.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-memory-zig-v2.json) |
| Zig | Updated inventory records with inventory still enabled | Pass | 0 | [ui-memory-zig-v2.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-memory-zig-v2.json) |
| Zig | Logout in A during B's active stream, then sign back in | Pass | 0 | [ui-signout-zig.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-signout-zig.json) |
| Zig | Edit the first of two turns and regenerate the truncated history | Pass | 0 | [ui-edit-branch-zig.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-edit-branch-zig.json) |

| Zig measurement | Consumed positions | State | Live KV MiB | Pages owned MiB | Pool reserved MiB | Reusable MiB | WASM heap MiB | Evidence |
|---|---|---|---|---|---|---|---|---|
| Chrome UI | 127 | Filled | 2.977 | 3.000 | 9.000 | 3.000 | 584.812 | [ui-memory-zig-v2.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-memory-zig-v2.json) |
| Chrome UI | 128 | Filled | 3.000 | 3.000 | 9.000 | 3.000 | 584.812 | [ui-memory-zig-v2.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-memory-zig-v2.json) |
| Chrome UI | 129 | Filled | 3.023 | 6.000 | 9.000 | 0.000 | 584.812 | [ui-memory-zig-v2.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-memory-zig-v2.json) |
| Chrome UI | 512 | Filled | 12.000 | 12.000 | 15.000 | 0.000 | 590.812 | [ui-memory-zig-v2.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-memory-zig-v2.json) |
| Chrome UI | 512 | Filled | 12.000 | 12.000 | 15.000 | 0.000 | 590.812 | [ui-memory-zig-v2.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-memory-zig-v2.json) |
| Real-model WASM · cycle 1 | 0 | reset | 0.000 | 0.000 | 0.000 | 0.000 | 536.750 | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Real-model WASM · cycle 1 | 127 | filled | 2.977 | 3.000 | 3.000 | 0.000 | 559.062 | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Real-model WASM · cycle 1 | 128 | filled | 3.000 | 3.000 | 3.000 | 0.000 | 559.062 | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Real-model WASM · cycle 1 | 129 | filled | 3.023 | 6.000 | 6.000 | 0.000 | 562.062 | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Real-model WASM · cycle 1 | 512 | filled | 12.000 | 12.000 | 12.000 | 0.000 | 568.062 | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Real-model WASM · cycle 1 | 0 | released | 0.000 | 0.000 | 12.000 | 12.000 | 568.062 | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Real-model WASM · cycle 2 | 0 | reset | 0.000 | 0.000 | 12.000 | 12.000 | 568.062 | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Real-model WASM · cycle 2 | 127 | filled | 2.977 | 3.000 | 12.000 | 9.000 | 568.062 | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Real-model WASM · cycle 2 | 128 | filled | 3.000 | 3.000 | 12.000 | 9.000 | 568.062 | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Real-model WASM · cycle 2 | 129 | filled | 3.023 | 6.000 | 12.000 | 6.000 | 568.062 | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Real-model WASM · cycle 2 | 512 | filled | 12.000 | 12.000 | 12.000 | 0.000 | 568.062 | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Real-model WASM · cycle 2 | 0 | released | 0.000 | 0.000 | 12.000 | 12.000 | 568.062 | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |

| Zig allocator-only stress | Per-slot positions | Pool reserved MiB | Reusable MiB | WASM heap MiB | Evidence |
|---|---|---|---|---|---|
| empty | 0/0 | 0 | 0 | 24.75 | [two-slot-budget.json](workspace-agent-two-tab-20261206-data/two-slot-budget.json) |
| 2 live owners | 129/127 | 9 | 0 | 72.375 | [two-slot-budget.json](workspace-agent-two-tab-20261206-data/two-slot-budget.json) |
| 32K owner evicts other slot at cap | 32768/0 | 768 | 0 | 831.375 | [two-slot-budget.json](workspace-agent-two-tab-20261206-data/two-slot-budget.json) |
| full clear | 0/0 | 768 | 768 | 831.375 | [two-slot-budget.json](workspace-agent-two-tab-20261206-data/two-slot-budget.json) |
| refill | 0/32768 | 768 | 0 | 831.375 | [two-slot-budget.json](workspace-agent-two-tab-20261206-data/two-slot-budget.json) |

Live KV counts the positions used by attention. Owned pages include unused positions in the last page. A released page remains reusable inside the WASM heap. Heap size includes allocations beyond KV. The 32K allocator stress exercises capacity and eviction without running a 32K prompt through the model.

| Supplemental Zig check | Result | Evidence |
|---|---|---|
| Real model · 127, 128, 129 and 512 positions | Pass | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Real model · repeat 512-position fill without heap growth or weight reload | Pass | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Real model · both clears returned 12 MiB to the reusable pool | Pass | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Real model · matching logit hashes at corresponding positions in both cycles | Pass | [real-cache-cycles.json](workspace-agent-two-tab-20261206-data/real-cache-cycles.json) |
| Allocator only · single-owner 32K eviction and refill at a 768 MiB cap | Pass | [two-slot-budget.json](workspace-agent-two-tab-20261206-data/two-slot-budget.json) |

## Closing a tab

| Earlier browser integration check | Loads with both tabs | After borrower closes | After original host closes and survivor generates | Evidence |
|---|---|---|---|---|
| wllama | 1 | 1 | 2 | [two-tab-models.json](workspace-agent-two-tab-20261206-data/two-tab-models.json) |
| Zig | 1 | 1 | 2 | [two-tab-zig.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/two-tab-zig.json) |

On this Chrome build the SharedWorker coordinates a six-thread pool in an isolated frame. Closing the physical hosting tab requires one replacement load on the surviving tab's next request.

## Run completion

| Engine | Runner | Status | Recorded failure | Prior run warnings | Raw data |
|---|---|---|---|---|---|
| wllama | Alternating chat | Pass |  | 0 | [ui-isolation-wllama.json](workspace-agent-two-tab-20261206-data/ui-isolation-wllama.json) |
| wllama | Engine switch and cancellation | Pass |  | 0 | [ui-switch-wllama.json](workspace-agent-two-tab-20261206-data/ui-switch-wllama.json) |
| wllama | 2K benchmark | Pass |  | 0 | [2k-controlled-wllama.json](workspace-agent-two-tab-20261206-data/2k-controlled-wllama.json) |
| wllama | Memory / chat | Pass |  | 0 | [ui-memory-wllama-chat.json](workspace-agent-two-tab-20261206-data/ui-memory-wllama-chat.json) |
| wllama | Memory / cold | Pass |  | 0 | [ui-memory-wllama-cold.json](workspace-agent-two-tab-20261206-data/ui-memory-wllama-cold.json) |
| Zig | Alternating chat | Pass |  | 0 | [ui-isolation-zig.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-isolation-zig.json) |
| Zig | Engine switch and cancellation | Pass |  | 0 | [ui-switch-zig.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-switch-zig.json) |
| Zig | 2K benchmark | Pass |  | 0 | [2k-controlled-zig.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/2k-controlled-zig.json) |
| Zig | Memory / all | Pass |  | 0 | [ui-memory-zig-v2.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-memory-zig-v2.json) |
| Zig | Memory / all | Superseded harness run | The single-line chat input normalized a newline. The corrected observer and full run passed. | 0 | [ui-memory-zig.json](https://github.com/drmoyassine/frontbase-framework/blob/610d5b56f8034824b666f2df74b4f28bd4d44f46/docs/reports/workspace-agent-two-tab-20261206-data/ui-memory-zig.json) |

## Repository verification

| Check | Outcome |
|---|---|
| pnpm -r check | Passed across the workspace. |
| pnpm -r build | Exited 0. The full example Cloudflare Worker was 1028.5 KiB gzipped against the repository's 1024 KiB size budget. |
| Device-specific TypeScript check | Passed using the console package's TypeScript compiler. |
| Workspace Agent, auth and recovery Vitest regressions | 95 tests passed across 10 files on the final source. |
| Staged cf-full host smoke | Passed, including the inference frame isolation and SharedWorker response headers. |
| Staged asset identity | Every final console asset matched the source bytes of the tested build before instrumentation. The final index.html SHA-256 is 2875ef6503095500de3e2a69fb8741e7c18c06c0f5e5884cb0ff4a8f2ea378ab. |
| Pinned weights HTTP regression | Passed HEAD, partial GET, range validation and credential isolation. |
| Backend tenant matrix | 175/175 identifier-bearing operations isolated. |
| Unmodified backend compatibility gate | 252/334 operations measured with zero violations or unreachable operations. 31 operations were externally disabled and 51 had product-verified refusals. |
| Existing backend conformance fixture mutation | Failed the unique cache URL collision assertion. The baseline uses fresh databases per operation, so reusing that URL across operations does not create the intended conflict. The feature does not modify the backend checker or its fixtures. |

Implementation commit 795985c3 is on the isolated codex/shared-device-memory branch, based on d58add97. The feature has no changes to kernels.zig or worker.zig. Chrome used a production-built local console, synthetic account and inventory responses, and the actual Qwen model. Production deployment was outside this verification. [workspace-verification.json](workspace-agent-two-tab-20261206-data/workspace-verification.json)

A separate two-tab sign-out check without an active model cleared the second dashboard and recorded zero native model loads. [ui-signout-fast.json](workspace-agent-two-tab-20261206-data/ui-signout-fast.json)

## Reproducing the browser trials

Unpack the evidence ZIP. Run `pnpm --filter @frontbase/console build` in the tested checkout and keep that checkout as the working directory. Set `FRONTBASE_GGUF` to the pinned GGUF file and `FRONTBASE_CHROME` to the installed Chrome executable. The runner serves the built console on loopback. `FRONTBASE_UI_DIST` can select a separate console build.

Run `node <unpacked>/drivers/bench-2k-ui.mjs wllama <output>/2k-wllama.json` and repeat with `zig` in both places. Each invocation opens two tabs, warms the weights and rotates the three conditions three times. Different engines should run sequentially. The raw files include content hashes for the served model runtime and the exact synthetic chat history.
