# Sprint 3G · Inspecting a Workspace Agent turn

Local Studio verification on top of 3F `41649081`. The editor, browser and hosted workspace harness share the revision's loop policy. No deployment, change to production defaults, model promotion or live provider credentials.

## What to try

1. Open **Loop → Smart → Smart answers**. Automatic preserves the existing handling of integer requests. The built-in calculator lets Smart handle supported requests with custom sampling settings. Ask the model sends the request to generation. The shortcut requires the standard prompt and compatible context. Custom instructions, skills and linked sources keep their own handling. A calculation preference grants no tools.
2. **Settings** summarizes the configured limits. **Edit loop limits** focuses the existing deadline field. Direct branches, granted tools and runtime deadlines can further restrict the turn.
3. Choose **Test → Draft** or **Published**. **Steps** shows the route and type of evidence. **Stats** shows the branch, elapsed time, model passes, applicable tool and reply limits, and CPU threads when reported. A calculator result needs no model pass. A model response alone does not establish correctness.
4. Save the draft, publish it, then roll back and retest. Rollback publishes the earlier settings as a new revision.

The report contains fixed labels, bounded counts and flags. It excludes raw reasoning, tool arguments, record values, credentials and continuation IDs. The hosted response requires an explicit inspection request and the principal's existing draft-preview permission. The request flag is stripped before dispatch. Test keeps the latest trace in session state. Input still displays the submitted test message and profile instructions.

## What ran

| Local exercise | Cases per category | Total | Source checks |
| --- | --- | --- | --- |
| Chrome Studio after rollback | 20/20 each on addition, subtraction, exact record, ambiguous record and permission denial | 100/100 | Alternated the correct record's position, included a competing value, required a clarification on duplicate subjects and allowed no tool dispatch |
| Docker harness adapter | 20/20 each on calculator, listing, clarification, selection, denial and draft limits | 120/120 | 40 expected reads, zero wrong sources |
| Remote harness adapter | Same six categories, 20/20 each | 120/120 | 40 expected reads, zero wrong sources |

Each measured category cleared the 95% target. The inputs are patterned, with repeated wording and varying operands, records, identifiers and positions. These are checks of the route, the result where specified, and the effective revision. They do not measure general model accuracy.

- The [browser exercise](../../scripts/test-frontagent-studio.mjs) ran a single Nano GGUF through wllama with a 4,096-token context. Stats confirmed six active CPU threads, a Direct branch, a 65-token reply limit and generation on an explicit Ask the model turn. The latter checks that the request reached the model without tool dispatch. It does not score the generated arithmetic answer. The separate 100-case bank uses the Smart shortcuts and permission checks without inference.
- A calculator draft answered `Calculate 37 plus 12` with `49` while the previous revision stayed active. The published model setting handled the same request with a 60-second deadline. Rollback restored the calculator and 25-second deadline. Also checked keyboard access, focus transfer, desktop layout and 375 px width. The lowest sampled free RAM during the final browser checks was 3,064 MiB. This measures system headroom after browser launch, not model size or peak build memory.
- The [hosted exercise](../../scripts/research/frontagent-studio/hosted.mjs) uses disposable SQLite workspaces, real API reads and a local streaming provider double for each destination. It sets a 4K model window. It does not run a Docker or remote model. It checked all 80 tool dispatches against the expected operation and record, rejected consumed selections, exercised the draft permission intersection and checked that inspection metadata stayed out of tool and provider requests.
- During iteration, the selection test missed a required field clarification. The corrected test asks for the field before the read. The initial browser selector also matched a context option. It now targets the response-mode group. Branch reporting now uses the actual resolved loop, including on linked memory turns, and applies the native runtime deadline cap.

## Reproduce

Run from the repository root with installed dependencies and the pinned Nano GGUF. Use a local Chrome installation if the Playwright browser is absent. Run serially with free RAM available. The browser fixture uses loopback and the local model file.

```powershell
$env:FRONTBASE_SKIP_VERCEL_STAGE = '1'
pnpm.cmd -r --workspace-concurrency=1 build
pnpm.cmd -r --workspace-concurrency=1 check
node scripts/research/frontagent-studio/hosted.mjs
node packages/backend/test/workspace-agent-profiles.mjs
$env:STUDIO_BANK = '1'
node --expose-gc scripts/test-frontagent-studio.mjs 'path/to/LFM2.5-230M-Q4_K_M.gguf'
```

The first backend check read old agent declarations. A serial build followed by the recursive check passed. Staging of the tracked Vercel file was disabled and its hash remained unchanged. The console check normally covers only its service worker and client. A separate TypeScript check covered all 11 touched Studio source and test files with the project test declarations.

The agent test command passed. The 17 local runs included the Studio adapters, workspace profile API, previous calibration, switching, verification, integration and backend guard checks. The mutation tests detected 110/110 memory access changes and 5/5 workspace changes. During a memory-constrained pass, two of 84 focused console tests failed, one at the five-second timeout and one with the lazy preview still loading. The same eight files passed 84/84 on a serial rerun with unchanged timeouts.

```powershell
pnpm.cmd --dir packages/agent test
node packages/backend/test/agent-memory-mutation.mjs
node packages/backend/test/pages-workspace-mutation.mjs
pnpm.cmd --dir packages/console exec vitest run --maxWorkers=1 --no-file-parallelism src/components/agent/deviceInference.test.ts src/components/agent/WorkspaceLoopEditor.test.tsx src/components/agent/WorkspaceTestPanel.test.tsx src/components/agent/workspaceTestTrace.test.ts src/components/agent/workspaceDialogue.test.ts src/components/agent/PromptSectionsEditor.test.tsx src/components/agent/wllamaSession.test.ts src/components/agent/publishedProfiles.test.ts
```

## Still open

Sprint 3H should freeze a single revision and exercise actual workspace and eligible visitor runtimes, offline restart, access changes, cancellation, failure and rollback. Short prompts here do not qualify a full context window. Host-specific latency, language generalization, experimental model switching, independent verification and retry policy remain separate from this Studio check.
