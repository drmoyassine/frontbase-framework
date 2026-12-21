# FrontAgent 3.0B.1 experiments

[Report](../../../docs/evidence/frontagent-coverage-3-0b1.md) · [Primary protocol](protocol.md) · [Additional memory experiment](replication.md)

Run `python scripts/research/frontagent-coverage/replay.py` to verify the CSVs with the Python 3.11 standard library. Leave assertions enabled. The replay checks pairings, scopes, legal outputs, timing limits, candidate coverage and exact selections. Synthetic IDs identify the case, template group, pattern and domain. A blank source is an unscoped question. A and B identify the selected input row. The column `p` is an uncalibrated missing-information score. The development fields in the first two result tables describe the initial signed gate. The later policy tables use the frozen gate. Times are milliseconds and available RAM is in MiB.

## Reproduce inference on Windows

Use an isolated lab, one model at a time. Keep 3 GiB available before starting. A stop for low memory, a missing trial or a nonzero exit invalidates the run. Follow [the previous lab](../frontagent-budget/README.md) through its Node fixture generation with the same pinned local dependencies, models, Chrome, built checkout and environment. The lab variables `B_MODELS` and `WSP_MODELS` refer to the same verified model folder. Point `PREVIOUS_LAB` to the absolute path of that lab. Keep the new lab separate. Send the new scripts to a fresh directory in `$lab`, including `launch.mjs` and `data.mjs` from [frontagent-wsp](../frontagent-wsp/README.md). Use no downloaded arrays or reused cache files. Invalidate local feature arrays after changing code, model or tokenizer.

Generate the fixtures in PowerShell from the repository root.

```powershell
node "$lab/bank.mjs" --pilot
node "$lab/refinement.mjs"
node "$lab/contrast.mjs"
node "$lab/transfer.mjs"
node "$lab/checkset.mjs"
$model = Join-Path $env:B_MODELS 'lfm350.gguf'
function Invoke-CoverageTrial($bank, $mode, $output) {
    node "$lab/launch.mjs" $model $bank $mode | Out-File -Encoding utf8 "$lab/$output.log"
    if ($LASTEXITCODE) { throw "Incomplete trial $output" }
}
```

Run all Python commands from the new lab, and all browser commands from the checkout. `python prepare.py trial second` creates the development rankings. Then run these separate sessions.

```powershell
Invoke-CoverageTrial trial screen trial
Invoke-CoverageTrial second refine second
Invoke-CoverageTrial trial calibrate probe
Invoke-CoverageTrial second calibrate tune
Invoke-CoverageTrial trial names word
```

Score the pilot and prepare the locked list. The search compares two support sets with 720 configurations each. Neither the transfer answers nor the additional memory test participate in that search.

```powershell
python score.py trial gate two three full
python score.py second full gap short wide
python margin.py
python words.py
python focus.py
python search.py
python policy.py trial second transfer
python route1.py
```

Run `Invoke-CoverageTrial paired paired paired` from the checkout. Then run these commands from the lab.

```powershell
python outcomes.py
python stress.py
python match.py transfer
python match.py checkset
python demo.py
```

Finally run `Invoke-CoverageTrial memory memory memory` from the checkout. Finish in the lab with `python demo.py --score`, `python audit.py` and `python replay.py`. Compare selections and sample counts, allowing wall times and available memory to vary. Input hashes include the generated files and, in some development prompts, the measured encoder timings. Only compare a log hash to its own input file.

These programs reuse the earlier synthetic arithmetic and source filters. They are diagnostic scripts, outside the production harness. They never execute arbitrary model-generated code. The additional memory experiment uses authorized synthetic examples and transfers only the operation to fresh operands. It does not implement a production memory permission system.
