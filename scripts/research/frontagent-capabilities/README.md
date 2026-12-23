# Sprint 3C reasoning experiments

[Results and limitations](../../../docs/evidence/frontagent-capabilities-3c.md)

Research only. Use synthetic records. There are no write tools, automatic agent transfers or extra downloads. The model never receives expected results. Standard Qwen and the Horizon control run in separate processes.

## Replay without model weights

Run from a built checkout with Node 26.

```powershell
$r = "scripts/research/frontagent-capabilities"
node "$r/operators.test.mjs" 100
node "$r/stress.test.mjs"
node "$r/workspace.mjs"
node "$r/report.mjs"
node "$r/audit.mjs"
```

The typed tests supply the task category, structured observations and verified host scope. They score action, value and evidence IDs. The workspace exercise uses production SQLite migrations, page routes and published profiles with fixture approvals and prices. It exercises scope and correction boundaries without generating language. The expression menu and adjustment scripts evaluate simulated decisions. No model can authorize a read by producing a name or a label.

## Reproduce native trials

Follow the [Q.5 prerequisites](../frontagent-qwen/README.md). Set `Q_NATIVE` to the llama-server directory, `Q_STOCK` to the pinned Q4_K_M file and `Q_LAB` to a private empty directory outside Git. Put the pinned Horizon GGUF there as `horizon.gguf`. Alternatively, set `LAB4` to the same directory and run `python -B scripts/research/frontagent-workspace/serial.py prepare` with the three verified tensors in a sibling sprint30q5 directory and NumPy on the Python path. No weights are included.

```powershell
$env:PYTHONPATH = (Resolve-Path "scripts/research/frontagent-qwen").Path + ";" + $env:PYTHONPATH
$env:OPENBLAS_NUM_THREADS = "1"
$env:OMP_NUM_THREADS = "1"
node "$r/banks.mjs"
node "$r/variants.mjs"
node "$r/adjust.mjs"
node "$r/direction.mjs"
node "$r/mirror.mjs"
node "$r/reverse.mjs"
node "$r/second.mjs"
python -B -u "$r/native.py" pilot stock direct
python -B -u "$r/native.py" pilot horizon direct bounded
foreach ($model in 'stock','horizon') {
    foreach ($bank in 'develop','revise','fresh','adjust','reverse','direction','transfer','mirror') {
        python -B -u "$r/native.py" $bank $model direct
        if ($LASTEXITCODE) { throw "Interrupted $bank $model" }
    }
}
python -B -u "$r/native.py" depth horizon short
python -B -u "$r/native.py" native horizon short bounded deep
python -B -u "$r/native.py" second horizon short bounded
# Diagnostic replay of the pilot timeout, scored separately.
python -B -u "$r/native.py" repeat horizon bounded
node "$r/report.mjs" "$env:Q_LAB"
```

One generator, 4,096 tokens, six CPU threads, no GPU or prompt reuse. The [Q.5 server](../frontagent-qwen/engine.py) verifies weights, context and threads, waits for eight successive readings of at least 4,600 MiB available RAM and stops below 2,550 MiB. Wait for extra headroom on a busy machine. A timeout counts as a failed example. To resume after interruption run the same command against the same directory. The runner checks the prompt, case metadata, generation budget and model hash before reusing an observation. This sprint also ran `repeat horizon bounded` to diagnose the first timeout. That repeat never replaces the first result.

The [stream client](../frontagent-qwen/extended.py) discards private reasoning. Save only final answer text, counters and stop reasons. Set `BANK` to a split name, `DETAIL=1` for categories and `MISSES=1` to inspect final answers. To export an independent set of results use a separate checkout and pass `--save` after the scratch directory. Exact grades ignore case, surrounding whitespace and a final period. Tool grades use validated local arithmetic. A menu is graded using its actual option order. Decoy counts are strict full-answer matches and will miss ambiguous or verbose errors.

The development sets are reused across variants. The fresh set is a small screen, with additional diagnostic replays of selected prompts. The adjustment set intentionally supplies a verified subtotal, changing both the information presented and the task. It cannot establish a causal effect from a prompt change alone.
