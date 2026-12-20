# FrontAgent 3B.2 browser experiment

Use Node 26 at the repository root and the revisions in the [manifest](results/frozen.json). This is an English, factory-profile lab with a read-only loopback endpoint. All records are synthetic. Nothing in this directory registers a product route.

## Replay

This recreates the instrument in an unused path, verifies each instrument hash and the case hash, runs the guard tests, and checks the four committed tables. No model downloads or inference. The output directory retains per-case review files. The strict scorer returns 1 on two recorded baseline failures. Replay requires those exact tables and fails on any source violation or candidate error.

```powershell
$experiment = 'scripts/research/frontagent-listing'
$destination = Join-Path $env:TEMP ('frontagent-replay-' + [guid]::NewGuid().ToString('N'))
node "$experiment/verify.mjs" $destination
```

- [Suite](suite.mjs) includes the 31 conversation and tool checks for each profile, ID questions, a real device-clock check, the offline compass and page prompts, changes of subject, picker resets, negative cases and explicit lists. A matched subset runs under four policies. The larger comparison pairs the two list candidates. The scripts for the pilot overlap the main bank. Their results are separate.
- [List policy](list-route.mjs) normalizes an explicit request in the test adapter. It calls the unchanged parser and checks for exactly one granted read. [Dispatch](dispatch.mjs) uses the same budgeted reader. [Driver preparation](prepare.mjs) instruments the existing clarification coordinator and browser runner in an empty scratch directory. The coordinator checks the request sequence and scope before returning the new plan. Labels and expected answers stay in Node.
- [Frozen scoring](rubric.mjs) uses the original grant, message and argument checks. [Trace](trace.mjs) reports a matched subset and keeps individual timeouts. [Second pass](second-pass.mjs) handles punctuation and explicit phrasing separately. [Conclusion review](answers.mjs) can produce ambiguous answers with `--blind`. Review output hides profile and arm. Never use improvements from a scorer change as evidence of new model ability.
- [Delta replay](replay.mjs) checks every earlier question and picker step for the new branch, loads previous responses only for unaffected cases, and substitutes new browser results for the affected requests, the conversation suite and definition controls. It rejects drift or unsafe actions. The 111 saved native arithmetic outputs are reused. This estimates the combined policy on known examples. It is not a fresh run of every old conversation.

## New browser run

Use an unused directory outside the repository. Start from the pinned source with its workspace dependencies installed. Use the local assets and Python setup from [3B.1](../frontagent-intent/README.md), including the exact Horizon GGUF checked by the instrument. Weights and development credentials do not belong in this folder. Set `B_MODELS`, `FB_QWEN_FILE`, `CHROME_EXE` and the Python module path before starting.

```powershell
$experiment = 'scripts/research/frontagent-listing'
$env:SOURCE_ROOT = (Get-Location).Path
$env:Q_LAB = Join-Path $env:TEMP ('frontagent-run-' + [guid]::NewGuid().ToString('N'))
$env:TZ = 'Asia/Kuwait'
$env:FB_TYPED_READS = '0'
$env:FB_CONVERSATION_CONTROL = '0'
$env:FB_CHECK_REPLIES = '0'
$env:PYTHONPATH = (Resolve-Path 'scripts/research/frontagent-qwen').Path + ';' + $env:PYTHONPATH
node "$experiment/prepare.mjs" final
if ($LASTEXITCODE) { throw 'Source or freeze mismatch' }
node --test "$experiment/test.mjs"
if ($LASTEXITCODE) { throw 'Guard test failed' }
python -B -u "$env:Q_LAB/serial.py" nano mini vision qwen
if ($LASTEXITCODE) { throw 'Review the partial recordings before continuing' }
foreach ($script in 'trace','replay','answers','summarize') {
    node --max-old-space-size=184 "$experiment/$script.mjs" nano mini vision qwen --save
    if ($LASTEXITCODE) { throw "Review $script" }
}
```

Use `sample` in place of `final` for the 48-script pilot, run Nano alone, then use only `summarize.mjs nano --save`. Serial execution uses a Windows file lock, observes free memory, waits for headroom and can resume from completed rows. `frozen.json` describes the generated driver. Its legacy `regression` field counts the upstream driver's separate regression array, which is empty here. The suite itself mixes new and previously tested cases as detailed in the report.
