# FrontAgent 3A routing experiment

[Findings and limitations](../../../docs/evidence/frontagent-routing-3a.md) · [Delivery plan](../../../docs/plans/frontbase-agent-consolidation.md#module-3-delivery)

## Replay the recorded evidence

Use Node 26.7 or a compatible version that imports TypeScript and supports synchronous module hooks. Run from the repository root. No inference, browser, network or credentials are needed for replay.

```powershell
$d = 'scripts/research/frontagent-routing'
$env:SOURCE_ROOT = (Get-Location).Path
$env:Q_LAB = (Resolve-Path $d).Path
node --test "$d/route.test.mjs"
node "$d/verify.mjs"
node "$d/transfer.mjs" "$d"
node "$d/tabulate.mjs"
node "$d/review.mjs" --detail
$env:REVISION = '2'
node "$d/review.mjs" --screen
```

- The original 14 development requests and 42 screening requests are in [bank.mjs](bank.mjs). The 21 follow-up prompts are in [challenge.mjs](challenge.mjs) and eight definition/lookup contrasts in [contrast.mjs](contrast.mjs). The browser consumes the repository's original catalog prompt sequence as a separate control. Hash checks use LF line endings.
- [pilot.mjs](pilot.mjs), [screen.mjs](screen.mjs) and [revised.mjs](revised.mjs) are frozen, self-contained browser functions. Their source hashes identify the three iterations in the evidence. Preserve snapshots when revising. The optional [catalog context](ground.mjs) for definitions uses only a granted read label. The [intent refinement](intent.mjs) and [final definition policy](meaning.mjs) each apply on top of the revised policy. An [eight-case check](probe.mjs), [alternate wording](transfer-set.mjs) and [final catalog contrasts](catalog-test.mjs) test transfer. Compare the [generated glossary](glossary.mjs) with [catalog type rendering](catalog-type.mjs). Both require a matching permitted read in MiniLM’s top three, at least 0.45 similarity and an exact built-in label. Only the latter answers these definitions without generation. The [final intent check](purpose.mjs) also covers Smart fallthrough when a tool scores highly. The [last eight prompts](unseen.mjs) use different wording. Use REVISION=3 to see outcomes before that change. Replay checks that previously measured screen and catalog decisions did not change. The browser receives the question, eligible tools, classifier advice, profile and existing helper functions. It never receives scores. The benchmark uses an isolated page and an in-memory backend. The app bundle imports none of these hooks.
- [verify.mjs](verify.mjs) verifies identities, dispatches, policy replay, granted lists, source selection, resource checks and sample coverage. [review.mjs](review.mjs) defaults to the last policy, with `--screen`, `--fresh`, `--detail`, `--show` or `--all`. Output includes warm first-text times in ms, prompt tokens including reused prefixes, generated tokens, and outcome counts per group. The traces contain only synthetic tasks and final outputs. First text on deferred tasks estimates the sum of browser routing and the separate, warm native generation through completion. Queueing, model swaps and UI delivery are excluded.
- Use [score.mjs](score.mjs) to inspect the narrow English grading rules. Scores check target words, exact reads, specific clarification content, single values and numeric answers. They do not certify conversational quality, authorization or general reasoning. Failed turns stay in the accuracy denominator. Only turns with measurable text enter latency percentiles. `rival` flags words from a competing record, including possible mentions. It is distinct from a trace proving that a wrong row was selected.

## Repeat locally

Follow the [Q.5 setup](../frontagent-qwen/README.md#repeat-the-measurements) to get the pinned GGUF, input vectors, Python environment and CPU-only llama.cpp b13513 binaries. Use its hash-checked Horizon build, with no production model changes. Use a new scratch directory for measurements. Keep the settings from that setup, including `Q_NATIVE`, `Q_STOCK` and the thread limits. Point `B_MODELS` at the [profile fixture directory](../../test-frontagent-profiles.mjs), and `CHROME_EXE` at Chrome. The measured machine was running Windows. Use the same versions and browser build where possible.

```powershell
$env:SOURCE_ROOT = (Get-Location).Path
$d = (Resolve-Path 'scripts/research/frontagent-routing').Path
$env:PYTHONPATH = (Resolve-Path 'scripts/research/frontagent-qwen').Path
$env:Q_LAB = Join-Path $env:TEMP ('frontagent-3a-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $env:Q_LAB | Out-Null
Copy-Item -LiteralPath (Join-Path $work 'horizon.gguf') -Destination $env:Q_LAB
$env:FB_QWEN_FILE = Join-Path $env:Q_LAB 'horizon.gguf'
$env:PYTHONUTF8 = '1'
$env:FB_CONVERSATION_CONTROL = '0'
$env:FB_CHECK_REPLIES = '0'
$env:FB_TYPED_READS = '0'
$env:REVISION = '4'
Push-Location $env:Q_LAB
try {
    node "$d/native.mjs" | Set-Content -Encoding utf8 native.tasks
    if ($LASTEXITCODE) { throw 'Cannot prepare the source-scoped inputs' }
    python -B "$d/bounded.py" dev screen fresh
    if ($LASTEXITCODE) { throw 'Horizon Bounded stopped' }
    python -B "$d/bounded.py" dev --calculator
    if ($LASTEXITCODE) { throw 'Expression pilot stopped' }
    foreach ($mode in 'grammar','guided','example') {
        $splits = @('dev')
        if ($mode -eq 'example') { $splits += 'screen','fresh' }
        python -B "$d/program.py" $mode @splits
        if ($LASTEXITCODE) { throw 'Constrained generation stopped' }
    }
} finally { Pop-Location }

$bootstrap = ([uri](Join-Path $d 'instrument.mjs')).AbsoluteUri
function Invoke-FrontAgentRoutingScreen($version,$sets,$policies,$models) {
    $env:REVISION = $version
    $env:SPLITS = $sets
    $env:ARMS = $policies
    node --expose-gc --import $bootstrap scripts/test-frontagent-profiles.mjs $env:B_MODELS --catalog --system1 @models
    if ($LASTEXITCODE) { throw 'Browser comparison stopped' }
}
$liquid = @('nano','mini','vision')
$allModels = $liquid + 'qwen'
Invoke-FrontAgentRoutingScreen 2 'dev' 'smart,candidate,tools' $allModels
Invoke-FrontAgentRoutingScreen 2 'screen,suite' 'smart,candidate' $liquid
Invoke-FrontAgentRoutingScreen 2 'screen' 'smart,candidate' @('qwen')
Invoke-FrontAgentRoutingScreen 3 'screen,fresh,suite' 'smart,candidate' $liquid
Invoke-FrontAgentRoutingScreen 3 'screen,fresh' 'smart,candidate' @('qwen')
Invoke-FrontAgentRoutingScreen 4 'fresh,contrast' 'candidate' $allModels
Invoke-FrontAgentRoutingScreen 5 'fresh,contrast,probe' 'candidate' $allModels
Invoke-FrontAgentRoutingScreen 6 'probe' 'candidate' $allModels
Invoke-FrontAgentRoutingScreen 7 'probe,alternate' 'candidate' $allModels
Invoke-FrontAgentRoutingScreen 8 'probe,alternate,catalog' 'candidate' $allModels
Invoke-FrontAgentRoutingScreen 9 'catalog,unseen' 'candidate' $allModels
node "$d/transfer.mjs" $env:Q_LAB --emit
if ($LASTEXITCODE) { throw 'Failed to prepare transfers' }
Push-Location $env:Q_LAB
try {
    python -B "$d/transfer.py"
    if ($LASTEXITCODE) { throw 'Transfer replay stopped' }
} finally { Pop-Location }
node "$d/transfer.mjs" $env:Q_LAB
node "$d/verify.mjs" $env:Q_LAB --partial
node "$d/review.mjs" --fresh --detail
```

`--partial` permits checking a new run without re-creating retired pilot rows or the deliberately excluded broken UUID fixture. Only the full archived verification checks all historical row counts. A repeated browser command skips existing signatures. Use a fresh directory if any inputs change. Stop on a RAM guard exit. Never use a real profile, real tools or a live backend for this test.
