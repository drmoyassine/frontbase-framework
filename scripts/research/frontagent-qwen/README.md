# FrontAgent 3.0Q.1 to 3.0Q.4

[Decision and measurements](../../../docs/evidence/frontagent-qwen-3-0q.md) · [Plan](../../../docs/plans/frontbase-agent-consolidation.md#30q-quantized-qwen)

## Replay without models

From the repository root, with Python 3.11+ and Node 22+ on PATH, run

```powershell
python -B scripts/research/frontagent-qwen/test_qwen.py
python -B scripts/research/frontagent-qwen/replay.py
```

The replay uses a temporary directory and the existing 3.0C/D generators. It checks the authorized record before generating requests, regrades final answers and reconstructs prompt fingerprints from the inputs. The four public bank items are indexed by source row, prompt digest, expected answer and job digest in `sample.json`. Replay of those items uses the saved index. Rebuilding their actual prompt hashes requires the pinned public data. This is an archive check. Live CPU answers may vary by host.

## Repeat the measurements

Use an idle Windows x64 machine with the workspace dependencies installed and the browser packages built. These are research scripts. Keep production model files read-only. Use Python with NumPy (measured with Python 3.11 and NumPy 2.3.5) and the CPU binaries from [llama.cpp b13513](https://github.com/ggml-org/llama.cpp/releases/tag/b13513). The Windows CPU ZIP used here had SHA-256 `a831d156f8834afa32381dfbad2ff6c831e03a82bd73eff2ba64dd8acc269907`. Set `Q_NATIVE` to the folder containing llama-server.exe and ggml-base.dll. Set `Q_STOCK` to the existing Frontbase Qwen3.5-0.8B Q4_K_M GGUF with SHA-256 `bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517`. Set `CHROME_EXE` to a local Chrome executable for browser measurements. Keep at least 5 GiB of free disk space and preferably 5 GiB of free RAM. Never run Python with assertions disabled.

```powershell
$env:SOURCE_ROOT = (Get-Location).Path
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
$env:MKL_NUM_THREADS = '1'
$work = Join-Path $env:TEMP ("frontagent-qwen-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $work | Out-Null
Copy-Item -Path scripts/research/frontagent-qwen/*.py, scripts/research/frontagent-qwen/*.mjs, scripts/research/frontagent-qwen/sample.json -Destination $work
Push-Location $work
try {
    python -B bench.py prepare
    if ($LASTEXITCODE) { throw 'Failed to regenerate inputs' }
    python -B fetch.py
    if ($LASTEXITCODE) { throw 'Pinned research data unavailable' }
    python -B weights.py
    if ($LASTEXITCODE) { throw 'Weights did not verify' }
    python -B bench.py stock:screen:4096:off:on:64
    if ($LASTEXITCODE) { throw 'Initial trial stopped' }
    python -B trial.py stock:4096:paired+tweak+paper+mathoff matched:4096:paired+paper p50:4096:paired+paper sham:4096:paired direct:4096:paired bfbase:4096:paired bfedit:4096:paired horizon:4096:paired+paper
    if ($LASTEXITCODE) { throw 'Paired trial stopped' }
    python -B depth.py stock:4096 stock:8192 stock:16384 stock:32768 horizon:4096 horizon:8192 horizon:16384 horizon:32768 p50:4096 p50:8192 p50:16384 p50:32768
    if ($LASTEXITCODE) { throw 'Depth test stopped' }
    python -B adapt.py stock:4096:syntax+recall+extended p50:4096:syntax+extended matched:4096:extended horizon:4096:syntax+recall
    if ($LASTEXITCODE) { throw 'Follow-up stopped' }
    python -B adapt.py stock:4096:examples matched:4096:examples+reserved p50:4096:examples+reserved horizon:4096:examples
    if ($LASTEXITCODE) { throw 'Budget and example run stopped' }
    python -B check.py
    python -B depth.py prepare
} finally {
    Pop-Location
}
# Run each browser measurement from the repository root.
node --expose-gc "$work/browser.mjs" stock 4096
if ($LASTEXITCODE) { throw 'Stock browser trial stopped' }
node --expose-gc "$work/browser.mjs" horizon 4096
if ($LASTEXITCODE) { throw 'Horizon browser trial stopped' }
python -B "$work/replay.py"
```

`fetch.py` retrieves five small tensor ranges from the pinned [Qwen checkpoint](https://huggingface.co/Qwen/Qwen3.5-0.8B), the [MIT p50c files](https://github.com/RikiyaT/lm_understand-logs/tree/main/exp8_math/runs/p50c/edit), [MATH-500](https://huggingface.co/datasets/HuggingFaceH4/MATH-500) and [GSM8K](https://github.com/openai/grade-school-math). These files and all model variants stay in the disposable lab. The scripts only submit synthetic or public questions over authenticated loopback to a single CPU slot. Model thinking text is discarded. The launcher now waits for eight readings with at least 4,600 MiB available after a pressure stop during the depth run. Chrome uses the existing local Frontbase page with a temporary profile and a local-only model route.

Use a new working directory per independent run. An interrupted measurement can resume from its original work directory if the model hashes, code and prompts are unchanged. Skip rebuilding completed models. Stop other builds during inference. Memory guards sample available physical RAM and stop on low readings. They cannot guarantee a hard limit. Repeated observations on the same prompt are paired measurements and do not increase the number of independent questions.

## Q.5 extended reasoning

[Q.5 measurements](../../../docs/evidence/frontagent-qwen-3-0q5.md) use the same model, host binary and Python setup. Replay from the repository root without fetching models.

```powershell
python -B scripts/research/frontagent-qwen/test_extended.py
python -B scripts/research/frontagent-qwen/q5audit.py
```

The replay regenerates the scoped inputs, verifies the selected IDs, request signatures, memory and budget invariants, and aggregates recorded grades. Final text is discarded. An exact string can be checked by hashing a known value, but free-form text cannot be regraded from a digest. For a new measurement, create a fresh work directory as above, copy the Python and JavaScript files and `edits.json` into it, and run the following in that directory after setting the environment. Preserve the original `edits.json` reference. Do not use the directory containing the archived logs.

```powershell
python -B bench.py prepare
if ($LASTEXITCODE) { throw 'Input preparation failed' }
node label.mjs
if ($LASTEXITCODE) { throw 'Scoped inputs failed validation' }
python -B fetch.py
if ($LASTEXITCODE) { throw 'Pinned assets unavailable' }
python -B extended.py stock:4096:anchor:greedy+sample
if ($LASTEXITCODE) { throw 'Pilot stopped' }
python -B matrix.py
if ($LASTEXITCODE) { throw 'Window sweep stopped' }
python -B extended.py horizon:4096:pairs:reserve
if ($LASTEXITCODE) { throw 'Paired evidence test stopped' }
node fields.mjs
if ($LASTEXITCODE) { throw 'Record checks failed' }
python -B extended.py horizon:4096:fields:reserve+direct horizon:4096:c07:sample
if ($LASTEXITCODE) { throw 'Field or arithmetic follow-up stopped' }
python -B extended.py horizon:4096:lookups:direct stock:4096:lookups:direct p50:4096:lookups:direct
if ($LASTEXITCODE) { throw 'Direct comparison stopped' }
python -B q5audit.py
```

The matrix recreates just p50c and Horizon and verifies both against the prior hashes. It permits a single CPU model, checks minimum free RAM at startup and samples available memory while serving. New runs may stop at different cases due to host load. A resumed run skips matching signatures. Use a fresh directory if changing code, policies or weights.
