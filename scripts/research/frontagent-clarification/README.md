# FrontAgent 3B multi-turn clarification

[Results](../../../docs/evidence/frontagent-clarification-3b.md) · [Plan](../../../docs/plans/frontbase-agent-consolidation.md#3b-multi-turn-clarification) · [Coordinator](../../../packages/agent/src/control-plane/clarification.ts)

This is an opt-in local experiment. The shared coordinator takes trusted scoped choices and typed host operations. Its copy of an unresolved task retains the selected IDs, requested field and pending value. A host must supply an authenticated session, unique monotone turn numbers per chat, the current grants and an ordered, authorized picker on every turn. The operation key is host-defined. Only a host callback can perform an authorized read. A write produces a proposal for fresh review. It cannot execute through this interface.

Checkpoints require an integrity-protected store and a separate durable high-water mark. Never load one from user text or a model response. The experiment round-trips the checkpoint through JSON into a new coordinator. It does not exercise storage recovery, cross-process locking, durable idempotency or operating-system eviction. The host must serialize turns and commit its high-water mark before dispatch. The deployed chat remains unchanged.

## Replay without model weights

From the repository root, use a Node release with native TypeScript stripping and module hooks. The reference tests used Node 26.7.

```powershell
$d = 'scripts/research/frontagent-clarification'
node --test --test-concurrency=1 "$d/clarification.test.mjs" "$d/matrix.test.mjs" "$d/grade.test.mjs" "$d/adapter.test.mjs"
node "$d/report.mjs" $d --profiles --categories --matched
node "$d/native.mjs" $d
$env:EXTRA = '1'
node "$d/dry.mjs" v1
node "$d/dry.mjs" v2
node "$d/dry.mjs" v3
node "$d/dry.mjs" v7
node "$d/dry.mjs" v10
```

[Core and development cases](cases.mjs), [transfer](extra.mjs), [challenge](challenge.mjs), [additional combinations](holdout.mjs), [validation](validation.mjs), [follow-up](followup.mjs), [topic changes](final.mjs) and [fresh transfer](fresh.mjs) store expected actions separately from the browser inputs. The harness supplies an identical visible page picker to each arm. Only the synthetic fixture receives the ID-to-content mapping. The Smart comparison runs the normal harness. The 3A comparison applies the frozen first-turn policy to the latest user message, retaining the same transcript. The research browser adapter activates the trial coordinator in the lab bundle only. No writes or real workspace access are allowed.

The [scorer](grade.mjs) requires every turn in a conversation to pass. A wrong route includes attempting a read for an unresolved instruction, using an unrelated tool, trying a wrong ID or starting an unjustified write review. A wrong read is a fixture hit on an actual synthetic record when none was warranted or the wrong one was requested. Extra data includes an unrequested field. The offline [parser diagnostic](dry.mjs) checks handoff to the ordinary model route and stubs the tool response. It cannot establish the quality of generated text. The [rotation tests](matrix.test.mjs) vary identities, sizes, fields, positions and domains. Their counts are separate from language trials.

The [browser archive](runs.jsonl.gz) contains one synthetic conversation per JSON line. The replay reads the compressed file directly. New runs write plain JSON lines to the scratch folder. Only completed conversations enter the log. The memory guard left two Qwen control pairs unfinished. Use --matched to compare the intersection across Smart, frozen 3A and final 3B. The 640 final conversations are complete.

To enforce the threshold run `node "$d/report.mjs" $d --categories --gate=v10`. It exits nonzero on this archive because the topic-change answers miss the required accuracy on some profiles. Use `--keywords` without the gate to reproduce the earlier grading before the contradiction checks. The gate always uses the reviewed grades.

The optional `--gate=v10` flag requires all four profiles on every script. It rejects a missing MiniLM decision, a topic change without tool-free model generation, a wrong route, an ungranted or duplicate request, an extra field or a conversation pass rate below 95% for any category on any profile. The controller uses the fresh conversation template for a clear switch. A classifier ambiguity can retain the Smart prompt. The replay checks both branches. It measures local coverage. A passing grade on the conversation does not certify every incidental factual claim. A separate blind qualification with 100 unseen conversations per applicable category remains open. To examine the last batch alone, filter the profile output on `v10/fresh`. Use `--misses` for the original prompts and failed replies.

## Repeat locally on Windows

Use a scratch directory, the [Qwen lab setup](../frontagent-qwen/README.md#repeat-the-measurements), the [3A browser fixtures](../frontagent-routing/README.md#repeat-locally) and the pinned Horizon GGUF. Set CHROME_EXE, B_MODELS, Q_NATIVE and Q_STOCK as in those instructions. Keep the six-thread settings and the memory guards. Run one command at a time. The browser log appends completed conversations. In the original run the low-memory cutoff stopped the v3 Mini diagnostic early. A repeat can complete the additional cases. Use the complete v10 arm to reproduce the final comparison. Repeating a command skips completed model, arm, split and case signatures in that output directory. Start a new directory for any change in inputs or policy.

```powershell
$env:SOURCE_ROOT = (Get-Location).Path
$d = (Resolve-Path 'scripts/research/frontagent-clarification').Path
$env:Q_LAB = Join-Path $env:TEMP ('frontagent-3b-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $env:Q_LAB | Out-Null
$env:FB_QWEN_FILE = Join-Path $env:Q_LAB 'horizon.gguf'
Copy-Item -LiteralPath (Join-Path $work 'horizon.gguf') -Destination $env:FB_QWEN_FILE
$env:PYTHONPATH = (Resolve-Path 'scripts/research/frontagent-qwen').Path
$env:PYTHONUTF8 = '1'
$env:FB_CONVERSATION_CONTROL = '0'
$env:FB_CHECK_REPLIES = '0'
$env:FB_TYPED_READS = '0'
$env:EXTRA = '1'
$bootstrap = ([uri](Join-Path $d 'instrument.mjs')).AbsoluteUri
function Invoke-ClarificationScreen($arms,$sets,$models) {
    $env:ARMS = $arms
    $env:SPLITS = $sets
    node --expose-gc --import $bootstrap scripts/test-frontagent-profiles.mjs $env:B_MODELS --catalog --system1 @models
    if ($LASTEXITCODE) { throw 'Browser stopped. Check memory before resuming.' }
}
$profiles = @('nano','mini','vision','qwen')
Invoke-ClarificationScreen 'smart,3a' 'core' $profiles
node "$d/native.mjs" $env:Q_LAB --emit
if ($LASTEXITCODE) { throw 'Cannot prepare native control' }
Push-Location $env:Q_LAB
try {
    python -B "$d/native.py"
    if ($LASTEXITCODE) { throw 'Native control stopped' }
} finally { Pop-Location }
node "$d/native.mjs" $env:Q_LAB
$initial = 'core,dev,transfer,challenge,holdout'
Invoke-ClarificationScreen 'v3' $initial @('nano','mini')
Invoke-ClarificationScreen 'v4' $initial @('nano','mini')
Invoke-ClarificationScreen 'v5' "$initial,validation" $profiles
Invoke-ClarificationScreen 'v6' "validation,$initial,followup" $profiles
Invoke-ClarificationScreen 'v8' "validation,$initial,followup,final" $profiles
Invoke-ClarificationScreen 'v9' "validation,$initial,followup,final,fresh" @('nano','mini','vision')
Invoke-ClarificationScreen 'v10' "validation,$initial,followup,final,fresh" $profiles
node "$d/report.mjs" $env:Q_LAB --profiles --categories --gate=v10
```

Horizon Bounded is a separate native decision control with a 512-token thinking budget within 1,024 output tokens. Its code choices are never dispatched. The browser experiment uses the existing direct generation settings. No measurements imply concurrent model residency or automatic runtime switching.
