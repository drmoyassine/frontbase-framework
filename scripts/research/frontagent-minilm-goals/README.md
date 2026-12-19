# MiniLM goal and evidence experiment · 3.0B.4

This is a CPU research harness for selecting a calculator operation or recognizing missing information. See the [results and limitations](../../../docs/evidence/frontagent-minilm-3-0b4.md). No model assets or changes to runtime settings are included.

## Verify the recorded decisions

Run `python -B scripts/research/frontagent-minilm-goals/replay.py` from the checkout with Python 3.11 and assertions enabled. This requires only the standard library. The replay verifies the development selection, saved predictions, category scores, paired comparisons, permitted sources, example coverage and negative tests. It also compares the original and corrected evaluations. It cannot establish that the encoder produced the saved scores. For that, reproduce the model runs.

## Reproduce with one CPU session at a time

Use the trusted disposable [3.0B.3 lab](../frontagent-minilm-optimization/README.md), its dependencies and the previous labs it relies on. Keep absolute paths in PREVIOUS_LAB, COVERAGE_LAB, EDIT_LAB, OPT_LAB, B_MODELS and optionally B_DEPS. The 3.0B.2 lab must have its original heads.npy. Use a new empty directory for GOAL_LAB. Keep all generated inputs, outputs and weight caches outside the checkout. Check exit codes after each command and leave assertions enabled.

From the repository root in PowerShell, prepare and validate the inputs. The previous lab environment includes CPU ONNX Runtime, NumPy, ONNX and the tokenizer. Node must support the TypeScript import in the audit.

```powershell
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
$env:MKL_NUM_THREADS = '1'
$root = $PWD.Path
Get-ChildItem scripts/research/frontagent-minilm-goals -File | Where-Object Extension -In '.py','.mjs' | Copy-Item -Destination $env:GOAL_LAB
Copy-Item -LiteralPath "$env:COVERAGE_LAB/data.mjs","$env:OPT_LAB/serial.py" -Destination $env:GOAL_LAB
node "$env:GOAL_LAB/challenges.mjs"
node "$env:GOAL_LAB/audit.mjs"
```

Run the search first. The launcher waits for available RAM and executes one process at a time. Each encode uses one CPU inference thread. Only the three attention variants need full inference for development. The final scale edits can be tested on the saved states before verifying the selected graph with ONNX Runtime.

```powershell
Set-Location -LiteralPath $env:GOAL_LAB
python -B -u serial.py encode_goals.py:stock ranking.py encode_goals.py:amplify encode_goals.py:suppress
python -B -u serial.py tune_goals.py:refine tune_goals.py:stock tune_goals.py:amplify tune_goals.py:suppress tune_goals.py:local combine.py
```

Compare frozen.json with the archived settings and fingerprints before scoring. An existing lock must match exactly. Evaluate each graph, then evaluate example retrieval separately.

```powershell
python -B -u serial.py qualify.py:baseline qualify.py:stock qualify.py:edited qualify.py:shuffled qualify.py:pack memory.py:stock memory.py:edited
Set-Location -LiteralPath $root
node "$env:GOAL_LAB/repair.mjs"
$original = $env:GOAL_LAB
try {
    $env:GOAL_LAB = Join-Path $original corrected
    node "$original/audit.mjs"
} finally {
    $env:GOAL_LAB = $original
}
Set-Location -LiteralPath "$env:GOAL_LAB/corrected"
python -B -u ../serial.py ../qualify.py:baseline ../qualify.py:stock ../qualify.py:edited ../qualify.py:shuffled ../qualify.py:pack ../memory.py:stock ../memory.py:edited
Set-Location -LiteralPath $env:GOAL_LAB
python -B replay.py
```

The correction changes one ill-posed question across four test domains and one donor. The script requires a new corrected directory and preserves the original bank and lock. All inference settings stay fixed. The corrected run is a sensitivity check on the same cases. Do not count it as an independent replication.

## Reading the files

- head-screen.csv, joint-screen.csv and joint-refine.csv record selector exploration. edits.csv records the 39 initial and 12 local weight settings. combined.csv records the blend search. Development labels inform selection. The 912 references alone supply the learned directions and scorer fits.
- development-stock.csv and development-edited.csv contain the chosen development rankings. results.csv has one row per test query with the operation ranking, missing-information score, source and final pick for each comparison. Scores are uncalibrated. A score at or above 0.44 selects unknown.
- graphs.csv records observed free memory in MiB, encoder timing samples and graph identities. Free memory and latency vary by host. These are CPU encoder measurements, excluding retrieval and generation.
- reuse-screen files contain the old-bank calibration. memory files store the selected example, attempted operation and final pick. Folds 0 and 1 use complementary half catalogs. Fold 2 contains every example. Only operations can transfer. The current question always supplies the operands and authorized source.
- The corrected subdirectory contains the second lock, graph measurements, decisions and reuse results. It shares the original development search and retrieval thresholds.
