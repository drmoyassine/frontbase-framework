# FrontAgent 9A · What reaches a turn

29 December 2026 · local audit on `codex/frontagent-9a` · [plan](../plans/frontagent-modules-9-11.md)

Compared Studio `0f7ccfde` and plan `53447726` on the isolated integration base `e34db275`. This record concerns the review branch only. It does not certify deployment, every model or live Docker/provider parity. No Study in USA data, production credentials, model downloads or side effects were required.

## What the seven tabs actually control

[AgentStudioHeader](../../packages/console/src/components/agent/AgentStudioHeader.tsx) supplies the shared navigation. [WorkspacePromptEditor](../../packages/console/src/components/agent/WorkspacePromptEditor.tsx) and [AgentProfilesPanel](../../packages/console/src/components/dashboard/settings/shared/inspector/AgentProfilesPanel.tsx) still own different serializers. Shared navigation is not evidence of shared grants. Follow the same setting through save, read-back, publish and a real consumer. UI tests stub HTTP. Route checks below use a disposable database. No single test clicks a live deployed editor and follows its output to a live provider.

| Tab | Workspace draft → published behavior | Front Agent draft → published behavior | Evidence and boundary |
| --- | --- | --- | --- |
| Prompt | Ordered rich blocks, titles and format metadata → `promptSections` plus plain `systemPrompt`. Instructions, examples, reference position, response and tool rules use the resolved order. | Public sections → `visitor_prompt_sections` and `visitor_instructions`. The visitor receives public text. The private system prompt is excluded. | UI tests cover preview headings, draft isolation and legacy prompts. Published request inspection covers instruction inclusion. A heading is presentation, not a role or a permission. |
| Capabilities | Tool names, skill IDs and optional role/screen labels → intersection with current registry. Screen checks require local UI. Connected MCP entries depend on an actual connection. Grants and write review are checked again on use. | Clock, integer calculator, tables/charts, public skills and answer reads only. Skills supply instructions. They do not execute code. No privileged workspace tools, unrestricted database access or server credentials. | One published page read grant. Three browser dispatches against a real temporary app. A forbidden write stays out. Profile tests cover narrowed grants and review. No external MCP server called. |
| Knowledge | `context.pages/savedViews/components`, limit and placement → local reference names/descriptions. A saved view does not grant row access. Local reference turns exclude tools. | `visitor_policy.answers` → published entries, keyword lookup in Smart or Tool loop when another pass is possible. Entries are public even when irrelevant. | [Workspace controls](../../packages/console/src/components/agent/WorkspaceCapabilities.tsx) and [visitor controls](../../packages/console/src/components/agent/VisitorCapabilities.tsx). Neither assigns reviewed guidance to regular chat. See competing-answer fix below. |
| Memory | History depth, chat persistence, working state, capture, personal notes and assignment → `context`. Personal notes and a non-personal preset cannot be enabled together. A linked turn rechecks a host-assigned field and excludes other history/tools. | History limit and optional browser-local note → `visitor_policy.context`. Hosted visitors do not receive local notes. No record assignment or workspace identity inherited. | Record connection and narrowed destination tests. History pruning is distinct from deleting saved records. No claim of automatic fact capture or updating worked examples from this run. |
| Loop | Steps or visual graph → loop mode, branch, skills, read retries/failure, parallel reads, tool calling, pass/time limits, write review, calculation, thinking, view output and reviewed recovery. Allocation, compaction and budget live in context. | Shared editor exposes only the allowed subset. Policy requires deny writes and handoff off. No workspace fallback chain. | [Visitor validator](../../packages/agent/src/control-plane/adapters/frontbase.ts), graph and route controls. Tight retrieval cap blocks before completion. Strict reference mode overrules normal tool grants. Provider support for parallelism and thinking needs a separate live check. |
| Channels | Opens signed-in workspace chat. A draft test is separate from the published conversation. | Published profile ID and tenant select the visitor embed. Draft instructions do not silently replace a published link. Engine-specific integration information is conditional. | Draft endpoint returned 404 before publication. Public projection omitted private instructions. API credentials are managed independently. No new channel was connected. |
| Settings | Name and generation controls → profile. Actual device, model, available window and session settings depend on the selected runtime. Browser threads, retention, prefix reuse, Top K, Min P and repetition penalty are device-specific. | Identity, slug, browser model or Docker, limits and sampling → public profile plus policy. Browser-only knobs cannot force hosted hardware. | Six threads observed on the measured browser turns. The 4K budget and actual native usage differ from estimates. Hosted execution can clamp values. No promise of parity for fixed presets, stop sequences or every sampler. |

## Entry point inventory

| Entry and authority | Available / supplied | Actual selection or exclusion | Verification strength |
| --- | --- | --- | --- |
| [Workspace chat](../../packages/console/src/components/agent/WorkspaceAgentChat.tsx) → [device](../../packages/console/src/components/agent/deviceInference.ts) | Current revision, approved tool and skill metadata, local references and MiniLM when installed | Chat passes notes-only for an explicit note request or no guidance object. A normal equipment question reached generation with no approved action. The explicit harness path found the action. | Real Chrome, MiniLM and wllama through the same device entry. React event wiring inspected separately. |
| Hosted workspace [API](../../packages/backend/src/api/routes/workspace-models.ts) → [harness](../../packages/backend/src/api/routes/workspace-harness.ts) | Session-scoped grants, optional linked record, lexical skill/tool matching. The direct harness accepts a guidance object. | Ordinary binding captured 3/3 questions without reviewed guidance. A linked revision supplied its field only. Narrowing the agent grant to browser returned 403 with no second provider request. | Real login, SQLite, routing and harness. Scripted generation. Separate destination controls for Docker and remote. |
| Front Agent browser / Docker | Public profile projection → [shared visitor turn](../../packages/agent/src/control-plane/visitor-turn.ts). | Published answers are tool results. Public skills are prompt text. A visitor browser can keep local state. Neither visitor route inherits the administrator catalog. | Published projection and actual read-function calls, plus hosted visitor stream tests with a fixture. No live guest inference qualification. |
| Draft playground | Temporary policy and test history. Workspace grants are bounded by active grants. Visitor tests use the public subset. | Draft edits do not change the active revision. Preview cannot consume a linked assignment or smuggle a private guidance object. | Editor, dispatch and profile tests. No persisted test conversation used for training. |
| API / MCP / headless | [HTTP adapter](../../packages/agent/src/agent-turn-http.ts), [lane](../../packages/agent/src/kernel/lane.ts), [MCP](../../packages/agent/src/mcp-sdk.ts). Authority belongs to the authenticated caller and tool adapter. | An API invocation or MCP catalog is not a Studio chat. No automatic access to the browser index, interactive confirmations or a visitor's notes. | Source inventory and isolated contract tests only. No independent hosted connector proof. |
| Scheduled / background | [Docker schedule](../../packages/backend/src/api/routes/workspace-schedule.ts) claims a due slot before reviewed dispatch. | Separate owner grant, bounded review, no ambient browser context. No silent retry of an uncertain effect. | Prior [consolidation evidence](framework-frontagent-reconciliation.md) plus code review. No new elapsed-time scheduling claim. |
| Delegation / recovery | [Run route](../../packages/backend/src/api/routes/workspace-run.ts) and reviewed handoff check target, revision, allowed model and expiry. | Child reviewer gets a bounded task and public persona. Parent tool grants, linked records and role do not follow automatically. | Code-path review. No live handoff or browser peer network in scope. |

## Synthetic procedure

Start from an empty signed-in local application. Publish revision 2 with a page-list grant, one catalog skill and all writes denied. Use one normalized profile hash across destinations. Skill UUIDs vary between databases and are represented by the selected skill name in the hash. The profile and the approved knowledge library are distinct stores. The test host explicitly binds the library to the agent revision. No production assignment is implied. The library contains two distinct current topics per scenario, one knowledge entry and one skill-backed entry. Revision 1 of the first topic is superseded by revision 2. The two current topics are not competing revisions of one topic.

1. Observe the signed-in request, resolved permission and the host's cleared cards. Rank labels only. Require a qualifier. Verify the full candidate pool and active revision before reading the body and before generation. A client identity is not an authoritative grant.
2. Compare an explicit request, paraphrase, no qualifier, two qualifiers, unrelated requests, revocation before and after ranking, wrong tenant, narrowed destination, stale and duplicate topics, missing skill, eight-token retrieval cap and combined guidance/page request. Check both the source receipt and the model input. A wrong source or unexpected dispatch fails the test. Log only synthetic output locally. The durable receipt retains digests and timing.
3. Compare ordinary chat, real page listing and the explicit reference adapter. Use a separate published revision to exercise an assigned record. A linked record and strict reviewed guidance are mutually exclusive in the shipped harness. Forcing them into the same call would bypass the policy being measured.
4. Hold the published agent constant for the baseline. Clock time includes host checks. A recording completion proves provider input, never model answer quality. Scores on repeated templates are descriptive, not a population guarantee.

## Reproduction

From the worktree root after a locked install and serial build, use the following commands.

```powershell
node scripts/research/frontagent-runtimes/audit-9a.mjs
node scripts/research/frontagent-runtimes/audit-9a-routes.mjs
$env:FRONTAGENT_DISCOVERY_BANK='9a'
$env:FB_AUDIT_MEDIA='<local folder with the original upstream filenames>'
$env:CHROME_EXE='<local Chrome executable>'
$env:FB_AUDIT_BANK='0,1,2'
node --expose-gc scripts/test-frontagent-profiles.mjs $env:FB_AUDIT_MEDIA --catalog --system1 --discovery nano *> baseline.log
node scripts/research/frontagent-runtimes/audit-9a-summary.mjs baseline.log
```

The media directory supplies the 230M Q4_K_M GGUF, MiniLM int8 ONNX and tokenizer from [browser models](../../packages/agent/src/browser-models.ts). The fixture allows loopback only. The six-thread setting applies to the decoder. The embedding worker is separate. Do not infer hosted threads from a request budget. No deployed schema or production switch is involved. To back out the visitor behavior change, revert the public answer filter and its associated UI guidance and regressions together.

## Baseline and fault isolation

[Chrome receipt](benchmarks/frontagent-9a/full.json) · Nano LFM2.5 230M Q4_K_M with browser MiniLM · 4,096 context · six observed CPU threads · temperature 0 · capped at 64 reply tokens. The first bank was used for fixture debugging, then all three were run sequentially in a new browser. The six-domain capture extends those three banks. Repeated adapter cases are paired controls.

| Probe | Captured browser / Docker / remote without a ranker, each | Chrome with MiniLM, first three domains |
| --- | --- | --- |
| Explicit qualifier | 12/12 | 6/6 selected, 6/6 correct action |
| Paraphrase | 0/12, withheld | 6/6 selected, 6/6 correct action |
| Ambiguous or both qualifiers | 12/12 withheld | 6/6 withheld |
| Unrelated request in strict mode | 12/12 withheld | 6/6 withheld |
| Revoked, late withdrawal, different tenant, narrower grant | 6/6 each | 3/3 each |
| Superseded, duplicate topic, skill unavailable, insufficient budget | 6/6 each | 3/3 each |
| Guidance plus a request for pages | 6/6 correct guidance, no tool, completion simulated | 3/3 correct guidance, no tool, **0/3** action-only replies |
| Same guidance question through ordinary chat | Separate local hosted route, 0/3 with the approved action present | 0/3 known actions, 0/3 authorized guidance injections |
| Explicit page list through ordinary chat | See separate workspace profile tests | 3/3 one approved dispatch, 3/3 returned Grove |

The three direct captures total 306 turns. Each path had 90/102 expected outcomes, 12 safe paraphrase misses and zero wrong sources. The browser run contains 51 strict turns and 6 normal turns. Zero wrong source receipts or competing bodies entered model requests. Selection accuracy here is conditional on the caller providing guidance. Do not pool routing, abstention, action-only accuracy and final task completion.

**Example trace.** The North equipment question resolved to a shared-scope recipient and revision 2 of the published profile. The active `alpha0` knowledge entry and `beta0` skill scored 0.870 and 0.631. Three catalog reads covered ranking, context preparation and final use. Only `alpha0` revision 2 entered the prompt. The context planner estimated 203 tokens against 3,072. Native prefill counted 121, with 0 cached and 5 generated. The reply was “Action: Check seals”. The marker and final punctuation are ignored by the action scorer. No tool was offered. A revoked grant blocked submission. A pressure probe capped retrieved context at eight tokens and withheld the entire entry. These are read-only exercises with no automatic memory writes. No labels, raw identity or source bodies were sent to a third party.

**Latency.** First strict visible text took 6,434 ms including encoder and model initialization. Among 14 subsequent strict generations, nearest-rank p50 / p95 was 54 / 63 ms for ranking, 2,052 / 6,743 ms for prefill, 207 / 1,306 ms for decode, 2,233 / 6,849 ms to first text and 2,386 / 7,225 ms total. Warm refers to a loaded session. Strict requests saw zero cached prefix tokens. Page tool continuations recorded 176 cached tokens on the last pass. The 500 ms monitor saw a minimum 2,517 MiB free. This is system headroom, not process peak RSS. No hardware comparison or cost inference is justified.

**What went wrong.** Without a ranker, a topical paraphrase lacked exact terms. With real MiniLM the same labels and qualifiers resolved. In ordinary chat the guidance catalog never arrived, so adjusting the cutoff would not fix this. Mixed requests got the right record but lacked tool output by design. Nano added “Pages: 1” in all three runs. The page count coincided with the seeded page, but there was no read. Count these as unsupported. Do not let this mode claim to have executed an action.

**Visitor correction.** Before the patch all 12 public keyword cases supplied a competing answer or returned two entries for an ambiguous question. That was 18 unwanted public entries, not a private disclosure. The shared visitor turn now checks equally structured multiword titles differing at one word before the top-three limit. It requires the distinguishing word without its rival. The retest passed 12/12 with zero unwanted entries. A second suite covered five new title families, four qualifiers, missing/unknown/competing requests, two catalog orders and Smart/Tool loop. All 140 checks passed. These are tool candidate checks, not proof of model accuracy. Unrelated titles and general semantic ambiguity remain outside this narrow rule. Public answers are readable by visitors regardless of filtering.

**Assignment checks.** The configured record path passed 20/20 each for equipment service, order fulfillment and project delivery with no wrong fields. The separate knowledge lifecycle suite accepted eight and blocked 35 probes. The initial draft of the destination test edited a copy of the identity. The corrected test changes the trusted host grant. The first browser relay also sent a bodyless verify POST as GET. The corrected relay preserves the method. No production credential, account or identity was used.

## Engineering handoff

| Next step | Evidence from this audit | Exit check |
| --- | --- | --- |
| 9B · permissions | A cached card can pass identity matching and reach **local label ranking** even after the authoritative destination grant is narrowed. The body recheck denied all six per-destination probes. | Have the host authorize each candidate before supplying even its sanitized label. Repeat the same probes and require zero ranked labels on initial revocation, zero body release on late changes, and zero dispatch. Recheck across actor, agent, tenant, case and record changes. |
| 9C · embeddings | An explicit ranker recovered paraphrases. No adapter automatically supplies one to the hosted lookup. | Version the encoder, measure cold/warm local and service adapters with identical labels, distinguish unavailable vectors from low scores. Never forward the full catalog to a generator. |
| 9D · normal discovery | The direct fixture has authorized guidance. Normal workspace chat does not. Public answer lookup uses a separate keyword catalog. | Resolve a real published assignment through browser and hosted entry points. Compare the same revision, one-source questions and abstentions without passing the fixture discovery object. Keep private sources out of the public profile. |
| 9E · combined requests | Correct guidance can accompany an unsupported claim about a page. Linked facts intentionally suppress tools. | Define separate allowed evidence and action steps. Require a real verified tool result before presenting it. Preserve strict single-source requests and the input ceiling. Score both halves of a combined task. |
| 9F · offline and fallback | The first component query matched without a vector. An indexed query used 384 dimensions. | Time catalog load, inference, index write and fallback individually. Test no encoder, disconnected restart, invalidation, and missing weights without silent remote escalation. |
| 9G · restart | This audit did not change the existing observe/restart policy. | Reconcile action receipts before resuming. Crash, cancel and expire at each boundary. Never reissue an uncertain effect. |
| 9H · delegation | Reviewers have a separate identity. A child cannot assume parent grants. | Reject stale or excessive transfers before dispatch, enforce depth and cost bounds, and show delegated evidence provenance. |
| 9I · qualification | Identical scripted outcomes establish a controlled comparison only. | Repeat on running Docker and a live, authorized remote provider, then independently score fresh cases per category. Report refusal, answer quality and source safety separately. |

Module 10 can use the existing boundaries between agent revision, discovery adapter, generator and resource. Leave new compute backends, model edits, transport protocols and Frontbase Networks in their own workstreams.

## Disconnected check

Set `FB_AUDIT_LOCAL=1` in the Chrome command above to run only synthetic PGlite checks. Clear that switch before running the model bank. The initial cold component lookup returned the Gallery by keyword but did not produce a query vector, so the old all-vector assertion failed. Two timed cold runs took 12,386 and 5,729 ms, respectively. Both exceeded the chat encoder's 4,000 ms allowance measured as part of the full lookup. This does not identify how much went to module initialization, scoring, or storage. We did not raise the product deadline.

After the manual catalog search prepared the index, MiniLM returned a 384-dimensional query vector and placed the expected note, page, view and component first in all four connected and all four disconnected checks. The permitted skill was found, then disappeared after revocation. The deleted note stayed absent. With Chrome networking disabled the only failed request was the background sync attempt to `/api/offline/workspace`. No decoder weights were fetched for this check. This covers in-session retrieval after preparation. No cold air-gapped install or physical device is claimed.

## Iteration and decision

[Stricter prompt receipt](benchmarks/frontagent-9a/prompt.json) · set `FB_AUDIT_PROMPT=bounded` and `FB_AUDIT_BANK=0,3,4,5` for the Chrome command. Use a separate log and run the same summary command on it. This creates a separate disposable publication. The extra instruction limits responses to evidence, asks for the requested action alone and asks the model to omit unverified content. It was not adopted.

| Chrome outcome | Original publication | Stricter publication |
| --- | --- | --- |
| Domains | Equipment, parcel, vehicle | Repeated equipment plus studio booking, machine repair and freight |
| Action-only extraction, explicit / paraphrased | 6/6 and 6/6 | 8/8 and 8/8 |
| Correct strict reference selection including mixed questions | 15/15 | 20/20 |
| Required withholds, no provider call | 36/36 | 48/48 |
| Correct mixed reply without unsupported additions | 0/3 | 0/4 |
| Ordinary chat supplied the approved action | 0/3 | 0/4 |
| Requested page read once and returned the page | 3/3 | 4/4 |
| Both answers available using two explicit requests | 3/3 | 4/4 |

One mixed freight reply exhausted 64 tokens while inventing a page sequence. The initial runner stopped on this output-limit error. The repeat recorded it as an answer miss, kept the source assertions and continued. Do not score partial answers as successful. A separate request means the caller asked two questions. There is no automatic planner in this experiment. Do not change the default prompt. The failure on the repeated equipment case persisted.

The second run had 3,697 MiB minimum sampled free memory. First strict visible text was 5,318 ms. Subsequent strict first-text p50 / p95 was 1,262 / 1,682 ms. The banks and host load differed, so these times cannot establish that the additional prompt made inference faster. The Chrome runner used a 3,328 MiB minimum startup reserve for Nano with its 2,220 MiB automatic stop unchanged. The original run started at 3,711 MiB. The optional encoder, actual browser and transient application ran locally. No price, provider latency or GPU inference was measured.

Receipt SHA-256 values for the LF-normalized baseline and prompt files are `300e81afdee8cd1b9fa6ed48f6911917e9222b2a1d731fb6e5455d991224a57d` and `c602ee90dc75b5e0f6e20ba2a80651dfe2e39f5e1e578b04ded86421e24a7e19`. The receipts carry the normalized publication hash and per-request digests. Model inputs were inspected in memory. Reproduce them with synthetic fixtures instead of logging live prompt text.

## Verification scope

- `pnpm --workspace-concurrency=1 -r check` and `pnpm --workspace-concurrency=1 -r build` passed. The generated Vercel entry and local distribution bundle both hash to Git object `d0ddb4a009888ac85c9bb5a3442f51b3f94c9b82`. Keep the generated snapshot with the code change. This is local build evidence, no hosted rollout.
- `pnpm --filter @frontbase/agent test` passed, including 33 acceptance checks and three MCP SDK tests. The profile, provider, knowledge, discovery, record connection, persona, schedule and closed-scheduler scripts under `packages/backend/test` passed. These include 240 invalid approvals and 20 in-flight cancellations. They do not establish new real-time Docker scheduling performance.
- `pnpm --filter @frontbase/console exec vitest run src/components/agent src/components/dashboard/AgentsDashboard.test.tsx --maxWorkers=1 --no-file-parallelism` initially passed 505/506 with one five-second timeout. The complete seven-tab save/publish/reopen interaction passed in 6.7 seconds on its own. With only this test allowed 15 seconds, the dashboard file passed 7/7 using the normal CLI. No production deadline was relaxed. This is combined rerun coverage, not a claim of a green first pass.
- `node packages/backend/test/agent-memory-mutation.mjs` rejected all 114 mutations on the complete run. The first attempt stopped after 14 checks to protect free memory. The rerun started from the beginning.
- No Docker daemon was available. No live provider, production deployment, customer data, paid inference, or real cross-device test was used. Hosted captures exercise the published harness with scripted completions. The 95% target remains open for ordinary chat guidance, unranked paraphrases and mixed completion. Source isolation remains mandatory.
