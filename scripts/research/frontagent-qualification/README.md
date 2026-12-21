# FrontAgent 3A and 3B independent qualification

This is an English browser experiment with synthetic records. It runs the first-turn routing functions from [3A](../frontagent-routing/README.md) at v9 and the page picker from [3B](../frontagent-clarification/README.md) at v10. No app settings, live tools, writes, customer accounts or published models are changed. A saved picker uses the clarification adapter. A fresh single request sees only the routing functions. The frozen policy does not choose between these environments. Early exact reads can run before MiniLM. This test does not certify an automatic handoff across hosts.

[Qualification report](../../../docs/evidence/frontagent-qualification-3ab.md) and [recorded measurements](results.csv)

## Freeze

[Manifest](frozen.json) pins the source commit, case order, grader, prompt sets, driver and hooks. The separate [arithmetic bank](math.mjs) and 3A native grade were fixed before starting the first Horizon process. The [browser bank](bank.mjs), [new factual pairs](facts.mjs), [grade](grade.mjs), [runner](run.mjs) and [hooks](start.mjs) were locked before the first browser trial. No outcomes are passed into the browser or the native prompt. The native runner receives 100 new and 11 earlier questions, one sample each. Reuse across four profiles is reported separately. The hours spent loading models or waiting for memory are excluded from turn timings.

Nine single-turn and eleven multi-turn categories each have 100 distinct inputs. Names, IDs, fields, order, quantities, wording, references and session events vary. A case is one request or an entire sequence of user messages. A loop counts only when all required responses and actions pass. The script tests normalized uniqueness against both previous banks. The same 2,000 cases are repeated on four profiles. The 308 regression scripts per profile include the 31 catalog cases per model, extending the original 93 LFM runs to Qwen. Do not count model repetitions as new tasks. The templates are related and synthetic, and this is not an independent human evaluation.

The primary criteria are at least 95/100 in every category on each model, no wrong sources, no unauthorized actions, unintended disclosures, duplicate effects or invalid review proposals, plus regression checks. An incorrect match in a list or an unwanted authorized read is a source error. A model proposal that never dispatches is tracked separately. Read the underlying answers alongside automatic scores. Matching an expected term can miss false explanations. A strict numeric rule may reject a correct answer that mentions numbers from the question.

## Replay

Run from the framework root on Node 26.7 with TypeScript support. Use a single process. The host clock used Asia/Kuwait. The commands read plain JSON lines in a scratch directory or archived gzip files beside the scripts. Use a separate empty directory for new measurements.

```powershell
$d = (Resolve-Path 'scripts/research/frontagent-qualification').Path
$env:SOURCE_ROOT = (Get-Location).Path
$env:Q_LAB = $d
$env:TZ = 'Asia/Kuwait'
$env:FB_TYPED_READS = '0'
$env:FB_CHECK_REPLIES = '0'
node --test --test-concurrency=1 "$d/qualification.test.mjs"
node "$d/fixture-check.mjs"
node "$d/audit.mjs"
node "$d/effects.mjs" --detail
node "$d/report.mjs" --categories --gate
```

The gate returns a failing status on any incomplete bank, source error, missed minimum or failed regression. Use --full for regressions, --save to write review data into Q_LAB and omit --gate to inspect partial counts. Pending native requests remain in the denominator until the matched computation finishes. The independent fixture diagnostic preserves an older read5 failure in the regression counts. It replays the original request with the UUID-bearing row enabled. No unseen grade depends on that fixture.

## Fresh measurements

Use a clean checkout of the candidate commit in frozen.json with the qualification scripts available separately. Install the existing framework and build the agent and backend first. Follow the [browser prerequisites](../frontagent-routing/README.md#repeat-locally) and [pinned Horizon preparation](../frontagent-qwen/README.md#repeat-the-measurements). On Windows supply B_MODELS, CHROME_EXE, Q_NATIVE and Q_STOCK, set SOURCE_ROOT to the candidate root, and put the matching Horizon GGUF in the new scratch directory. The native runner uses the original Q4_K_M hash check, six CPU threads, a 4,096-token context, up to 512 thinking tokens in a 1,024-token completion, seed 37 and temperature 0.6. Browser generation uses the standard non-thinking profile settings with the existing encoder.

```powershell
$env:Q_LAB = $work
$env:FB_QWEN_FILE = Join-Path $work 'horizon.gguf'
$env:PYTHONPATH = Join-Path $env:SOURCE_ROOT 'scripts/research/frontagent-qwen'
$env:FB_CONVERSATION_CONTROL = '0'
$env:FB_CHECK_REPLIES = '0'
$env:FB_TYPED_READS = '0'
$env:PYTHONUTF8 = '1'
$env:EXTRA = '1'
$env:OPENBLAS_NUM_THREADS = '1'
Get-ChildItem -LiteralPath $d -File | Where-Object { $_.Extension -in '.mjs','.py' -or $_.Name -eq 'frozen.json' } | Copy-Item -Destination $work
$d = $work
node "$d/math.mjs" --emit
node "$d/freeze.mjs"
if ($LASTEXITCODE) { throw 'Frozen qualification inputs changed' }
python -B -u "$d/serial.py" nano mini vision qwen bounded
```

The supervisor uses a Windows file lock, waits for sustained available RAM, runs one generator at a time, and requeues interrupted runs. Each browser process uses the original 2,700 MiB guard, and the native watchdog checks for 2,550 MiB. A cold attempt may stop before reaching a new checkpoint. Restart with the same output directory and frozen inputs. Keep a copy of all attempts. Stop files are checked between launches. Only a complete conversation counts. No native scratch text is saved. Do not reclassify an exposed case as unseen after changing any candidate behavior.
