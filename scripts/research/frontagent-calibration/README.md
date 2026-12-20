# Sprint 3D confidence and cost experiments

[Results, limits and next steps](../../../docs/evidence/frontagent-calibration-3d.md)

This is a local research harness. The public APIs and production policies are unchanged. Run from a built checkout with Node 26. Tests use disposable data in memory.

## Replay without model downloads

```powershell
$r = 'scripts/research/frontagent-calibration'
node "$r/context.mjs"
node "$r/controls.mjs"
node "$r/workspace.mjs"
node "$r/followups.mjs"
node "$r/experiment.mjs" --development
node "$r/experiment.mjs"
node "$r/experiment.mjs" --hold
node "$r/cost.mjs"
node "$r/audit.mjs"
```

Use `DETAIL=1` for per-category counts and confidence bands. Use `MISSES=1` for missed final answers. [The native observations](results.json) and [the smaller budget comparison](compact.json) contain final answers, prompt signatures and timing counters. The independent audit asserts the saved outcomes. It should fail if a different candidate changes those outcomes. In that case preserve this baseline and separately score the new candidate.

## What the runner does

- [Development inputs](bank.mjs) and [additional calibration questions](tuning.mjs) fit the confidence estimates. The [first test set](unseen.mjs) is also used as regression data for the [revised parser](revised.mjs). The [last 24](transfer.mjs) are a separate transfer check.
- [The host fixture](context.mjs) obtains a published profile from a temporary app with SQLite. The app supplies scoped tables, field names and capacity units. A table is handed to the test as already authorized. Its type is never taken from an answer. [The workspace exercise](workspace.mjs) and [two-turn follow-ups](followups.mjs) test actual tool dispatch separately.
- [Policy](policy.mjs) resolves verified evidence. [The controller](controller.mjs) estimates answer accuracy and model latency from development traces. The admission check uses configured caps and expected p95 cost. It does not interrupt an in-flight inference at a wall time limit.
- [Scoring](metrics.mjs) includes abstentions and timeouts. Each model comparison field measured in ms covers inference only. Zero means there was no generation cost. The [audit](audit.mjs) reports the host routing time separately. It also checks that increasing model scores cannot change an authorized selection.
- An output of ASK denotes the need for clarification. Judge the actual question and choice in the separate workspace tests. A generic deferral fails. The secondary last-number diagnostic never earns credit.

## Reproduce with local weights

Use the [3C setup](../frontagent-capabilities/README.md) for `PYTHONPATH`, `Q_STOCK`, `Q_NATIVE`, `Q_LAB` and the generated Horizon copy. Use a new scratch directory outside the repository. No weights are downloaded by these scripts. Run the following commands serially. Stop if any command fails. Resume an interrupted native call with the same arguments. Each native run checks content signatures before reusing results. Python assertions must remain enabled.

```powershell
$r = 'scripts/research/frontagent-calibration'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
node "$r/bank.mjs"
node "$r/tuning.mjs"
node "$r/unseen.mjs"
foreach ($bank in 'pilot','tune','fresh') {
    python -B -u "$r/native.py" $bank horizon direct bounded
    if ($LASTEXITCODE) { throw "Stopped $bank Horizon" }
    python -B -u "$r/native.py" $bank stock direct
    if ($LASTEXITCODE) { throw "Stopped $bank stock" }
}
node "$r/experiment.mjs" "$env:Q_LAB" --development
node "$r/preflight.mjs"
python -B -u "$r/native.py" hold horizon bounded direct
python -B -u "$r/native.py" hold stock direct
node "$r/experiment.mjs" "$env:Q_LAB"
node "$r/experiment.mjs" "$env:Q_LAB" --hold
node "$r/cost.mjs" "$env:Q_LAB" --prepare
python -B -u "$r/budget.py" training
node "$r/cost.mjs" "$env:Q_LAB" --train
python -B -u "$r/budget.py" evaluation
node "$r/cost.mjs" "$env:Q_LAB"
```

The paired comparison expects the same four holdout decisions as the saved run. Check preflight output for `hold16` through `hold19`. A new time or model profile can change eligibility. A changed comparison set must be reported separately. To save new primary or compact traces use `--save` only in a separate checkout after verifying the split. The cost experiment reads the repository's primary results to select the paired cases. To use new measurements, export those primary results first.

All model tests use one process at a time with a 4,096-token context, six CPU threads, no GPU and no prompt caching. The [server monitor](../frontagent-qwen/engine.py) requires eight consecutive samples at or above 4,600 MiB before starting. It stops only its own process if free RAM drops below 2,550 MiB.
