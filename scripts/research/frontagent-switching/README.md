# Sprint 3E local switching and recovery

[Results and scope](../../../docs/evidence/frontagent-switching-3e.md) · [Trial inputs](qualify.mjs) · [Recorded observations](observations.json)

Run from the repository root. Replay uses Node 26, the workspace dependencies and built agent and backend. It loads no models.

```powershell
$r = 'scripts/research/frontagent-switching'
node "$r/controls.mjs"
node "$r/audit.mjs"
```

[Queue controls](controls.mjs) simulate interruptions and loss of ownership. [Local cost](cost.mjs) is a second admission check after the 3D router. It can defer an expensive route. It cannot grant a tool or choose another source. [The audit](audit.mjs) checks load and exit counters, timing records, interruption outcomes, exact replies and the six workspace categories. The live test rejects any tool call outside the expected name and ID before forwarding it to a temporary SQLite app. The saved source counts summarize these assertions. Rerun Chrome to exercise the actual calls.

## Repeat with local assets

Use a new directory outside Git for `LAB4`. Set `CHROME_EXE` to Chrome and `B_MODELS` to the directory containing `LFM2.5-230M-Q4_K_M.gguf`, `LFM2.5-350M-Q4_K_M.gguf` and `LFM2.5-VL-450M-Q4_K_M.gguf`. These experiments cover text only. Use Windows Python with the [3C prerequisites](../frontagent-capabilities/README.md) including `PYTHONPATH` for `engine` and `weights`. Supply the pinned research copy as `LAB4/horizon.gguf` or set `Q_STOCK` to the original Qwen GGUF and use the [workspace reconstruction](../frontagent-workspace/README.md) with the sibling `sprint30q5` tensor inputs. Keep original weights outside the scratch directory.

```powershell
$r = 'scripts/research/frontagent-switching'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
$env:Q_LAB = $env:LAB4
if (!(Test-Path -LiteralPath (Join-Path $env:LAB4 'horizon.gguf'))) {
    python -B -u -c "from engine import wait_ready;wait_ready(4096)"
    if ($LASTEXITCODE) { throw 'Memory guard failed' }
    python -B scripts/research/frontagent-workspace/serial.py prepare
    if ($LASTEXITCODE) { throw 'Check the pinned tensor inputs' }
}
foreach ($phase in 'pilot','tune','nano','mini','vision','quick') {
    $env:ROUND = $phase
    python -B -u -c "import sys;sys.path.insert(0,'scripts/research/frontagent-workspace');from serial import wait_for_ram;wait_for_ram('qwen')"
    if ($LASTEXITCODE) { throw 'Memory guard failed' }
    node --expose-gc --import "./$r/launch.mjs" scripts/test-frontagent-profiles.mjs "$env:B_MODELS" --offline-image nano
    if ($LASTEXITCODE) { throw "Stopped during $env:ROUND" }
}
node "$r/audit.mjs" --measure
```

The launcher checks Horizon SHA-256, serves it at a separate loopback path, and uses a fresh disposable Chrome profile each round. The final `nano` argument selects one invocation of the existing smoke launcher. The round determines which decoder actually runs. The pilot demonstrates a missing target with the ordinary loader. Tuning adds [cache inspection and queue guards](device.mjs). Each qualification starts fresh. The short-deadline trial uses timing only from the first two rounds. Each log uses exclusive creation. Keep failed trials and use a fresh directory to start over. The optional `--measure --save` export refuses to replace an existing observation file.

The sampler reads private bytes and working set from the test browser's reported PIDs every 100 ms. These are sampled peaks. Shared pages can count multiple times in the summed working set. Private bytes are a commit measurement. The independent free-memory guard closes the disposable browser below 2,650 MiB free. Never run two rounds or a workspace build concurrently on a constrained machine.
