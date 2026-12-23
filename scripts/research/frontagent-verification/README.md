# Sprint 3F · Local outcome verification

[Results, limits and decision](../../../docs/evidence/frontagent-verification-3f.md) · [Arithmetic observations](observations.json) · [Application observations](effects.json)

These experiments are outside the runtime. They use synthetic cases, disposable SQLite workspaces and a single CPU generator. No provider keys or production accounts are needed.

## Replay without a model

Start at the repository root with Node 26 after building the agent and backend. Leave `FRONTBASE_TEST_POSTGRES_URL` unset. The workspace test sends approved writes only to the disposable database.

```powershell
$r = 'scripts/research/frontagent-verification'
node "$r/controls.mjs"
node "$r/audit.mjs"
node "$r/workspace.mjs"
node "$r/review.mjs"
node packages/backend/test/verification-gates.mjs --fresh
```

The audit recomputes decisions from saved observations. The review checks numeric results and receipt counts. The last command exercises the backend verification rules using the fixture's reference answer. A fresh model run is required to reproduce the generation step.

## Reproduce generation

Use Windows, PowerShell 7.4 or later, Python with NumPy and the [pinned local llama-server setup](../frontagent-qwen/README.md). Set `Q_NATIVE` to the server directory, `Q_STOCK` to stock Qwen3.5-0.8B Q4_K_M and `Q_LAB` to a new private scratch directory outside Git. Set `LAB4` to the same directory. Use only synthetic fixture data. Do not run builds or other inference alongside these trials.

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$r = 'scripts/research/frontagent-verification'
$env:SOURCE_ROOT = (Get-Location).Path
$env:PYTHONPATH = (Join-Path $env:SOURCE_ROOT 'scripts/research/frontagent-qwen') + ';' + $env:PYTHONPATH
$env:LAB4 = $env:Q_LAB
$env:PYTHONUTF8 = '1'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
python -B -u -c "from engine import wait_ready; wait_ready(4096)"
```

Provide the local research model as `$env:Q_LAB/horizon.gguf` with SHA-256 `003f942774348b6e9149139c2a882f4eadf4e4b88cc3061dd409ef2c41a4f33f`. Alternatively, with the [three Q.5 tensors](../frontagent-workspace/README.md#browser-comparison) in the sibling sprint30q5 directory, run `python -B scripts/research/frontagent-workspace/serial.py prepare` once. No model is included in this directory.

```powershell
foreach ($bank in 'pilot','tune','fresh','transfer','final','missing') {
    node "$r/bank.mjs" $bank
}
python -B -u "$r/native.py" pilot v1
foreach ($version in 'v2','v3','v4') {
    foreach ($bank in 'pilot','tune') {
        python -B -u "$r/proposal.py" $bank $version
    }
}
foreach ($bank in 'fresh','transfer') {
    python -B -u "$r/proposal.py" $bank v2
}
foreach ($bank in 'pilot','fresh') {
    python -B -u "$r/paired.py" $bank
}
python -B -u "$r/quick_compare.py" pilot fresh transfer final missing
node "$r/audit.mjs" --measure
node "$r/effects.mjs" > "$env:Q_LAB/effect-checked.log"
node "$r/review.mjs" --measure
```

Use a fresh directory for another run. Input files contain only IDs and questions. The verifier receives no expected answer. The application fixture passes one authorized reference. Its `browser` label describes the message contract. The supplied transport runs local native Horizon. Use the first attempt of each paired trial as the control. No hidden reasoning is required for scoring. The optional `--save` flag on the two measurement audits refuses to overwrite an existing report. The 25-second deadline can change the outcome on different machines. Only compare paired measurements within a run.
