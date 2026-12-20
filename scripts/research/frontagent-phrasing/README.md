# 3B.3 · Read phrasing in the browser

This experiment keeps the main product unchanged. Its [English request adapter](route.mjs) sits in front of the [3B.2 grant-checked list policy](../frontagent-listing/list-route.mjs). The adapter recognizes one explicit list, preserving the resource. The same workspace read function still validates and executes it. The current profile, catalog, read-only flag, tool budget, sequence, cancellation and permission checks remain active. A modifier such as “for us” must appear in the opening. An ownership filter after the resource remains unresolved. A bare capability question does not warrant a new read.

## Stages

| Directory | Command argument | Bank and purpose |
| --- | --- | --- |
| pilot1 | pilot | First expansion, 200 Nano cases under both the parser and MiniLM confirmation |
| pilot2 | expanded | Second expansion, 200 different Nano cases under both conditions |
| pilot3 | candidate | Both development sets on the third expansion |
| screen | screen | Third expansion, additional policy tests, no inference |
| final | fourth | Fourth expansion, additional policy tests, no inference |
| verified | final | Fifth expansion, one frozen arm on Nano, Mini, Vision and Horizon |

[Preparation](prepare.mjs) reuses the pinned [browser instrument](../frontagent-listing/prepare.mjs). Every output directory must be new. Each stage has its own frozen case order, grading and adapter hashes. The script inserts candidate source into the instrument. It supplies expected actions, answers and labels only to Node.

- [Development](development.mjs) and [challenge](challenge.mjs) are reusable calibration sets. The three pilots overlap. MiniLM here means requiring its adjusted vote to agree with the exact parsed source before executing. The parser-only condition retains semantic discovery for other tasks.
- [First transfer](heldout.mjs) and [fourth-round cases](qualification.mjs) informed changes. They remain visible in the browser results under `transfer` and `fourth`. The policy table counts only single decisions. The browser also tests every step of replacement, interruption and revocation.
- [Final validation](validation.mjs) checks normalized list-bearing turns against the earlier banks. Each of 12 groups has 100 requests or conversations. The same English templates recur with different resources, modifiers and roles. Profile repetitions do not increase the number of distinct tasks. The 831 prior controls comprise 800 list-related cases and 31 chat and catalog checks. The archived previous control is the comparator for gains and losses.
- A separate extraction check uses 100 pairs. Each word question occurs alone and after a picker prompt. The questions were reserved before the first generation and excluded from tuning. The primary answer-only extractor remains fixed. The [paired check](pairs.mjs) tabulates exact conclusions, competing words, single-letter answers and recovery. It also audits the actual requests on the 1,200 fresh cases. The [diagnostic](positions.mjs) breaks down the same answers by requested position. It reports identical raw replies and the range of changes in cached plus evaluated prompt tokens, interrupted minus direct. These paired columns recur on both condition rows. Count them once per question. The driver can change the system instruction after a topic switch.
- [Score](score-run.mjs) retains every error. A wrong destination, duplicate call, leak, unauthorized action, invalid review, unwanted call, failed independent check, runtime error or lost regression causes a failing status. Report 95% as a directional goal **per category**. Keep the separate generation and list scores visible.

## Replay without models

At research base `f554c021`, with this experiment present, run Node 26 from the repository root. The original branch dependencies should be available. This uses one small Node process at a time for each step.

```powershell
$lab = 'scripts/research/frontagent-phrasing'
$work = Join-Path $env:TEMP ('frontagent-replay-' + [guid]::NewGuid().ToString('N'))
node "$lab/verify.mjs" $work
```

Use `--inputs-only` to reproduce the six frozen manifests, nine guards (including a post-run check of 16,000 variations on the 500 positive cases) and pure policy table without expanding the four sets of browser recordings. The report files for the pure policy stages are manifests only. The [combined policy table](results/verified/policy.csv) separates the stages. An original parser miss in this table only describes its explicit path. It does not predict the downstream behavior of stock chat.

## New browser measurements

Follow the [previous setup](../frontagent-listing/qualification/README.md) for Python, local model files, pinned Horizon hash and Chrome. Set `B_MODELS`, `FB_QWEN_FILE` and `CHROME_EXE` first. Run one stage at a time. The following commands run the final stage.

```powershell
$lab = 'scripts/research/frontagent-phrasing'
$env:SOURCE_ROOT = (Get-Location).Path
$env:Q_LAB = Join-Path $env:TEMP ('frontagent-run-' + [guid]::NewGuid().ToString('N'))
$env:PYTHONPATH = Join-Path $env:SOURCE_ROOT 'scripts/research/frontagent-qwen'
$env:TZ = 'Asia/Kuwait'
$env:FB_TYPED_READS = '0'
$env:FB_CHECK_REPLIES = '0'
$env:FB_CONVERSATION_CONTROL = '0'
node "$lab/prepare.mjs" final
if ($LASTEXITCODE) { throw 'Freeze failed' }
python -B -u "$env:Q_LAB/serial.py" nano mini vision qwen
if ($LASTEXITCODE) { throw 'Inspect the browser logs before resuming' }
node "$lab/score-run.mjs" --save
if ($LASTEXITCODE) { throw 'Review the reported failure' }
node "$lab/pairs.mjs" --save
node "$lab/positions.mjs" --save
```

For a pilot, substitute its command argument, run only Nano and omit both paired checks. The serial supervisor waits for startup headroom and pauses on memory pressure. Resume with the same directory and supervisor command. Preserve all recorded rows. Never load two profiles concurrently. The single-run lock belongs to the output directory, so do not start different directories in parallel. Chrome warmup verifies 4,096 context and six generation threads. A direct parser decision does not invoke the generator.
