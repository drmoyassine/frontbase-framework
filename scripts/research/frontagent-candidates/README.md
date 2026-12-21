# MiniLM candidate verification · 3.0B.5

A local CPU experiment on a fixed menu of arithmetic operations plus an insufficient-information option. The [report](../../../docs/evidence/frontagent-minilm-3-0b5.md) includes the fresh, confirmation and regression results. No application imports these files.

## Replay without a model

Run `python -B scripts/research/frontagent-candidates/replay.py` with Python 3.11 and assertions enabled. This uses the standard library. It reconstructs the decisions from the saved scores, checks all permitted operations against the question archive, verifies example coverage and runs negative tests. It does not recompute MiniLM embeddings or train the scoring heads.

- [questions.jsonl](questions.jsonl) contains one synthetic task per line, including the original request, scoped input, permitted operations and expected answer. Join `id` to `case` in the CSV files.
- File prefixes identify the original corrected 3.0B.4 regression set (`prior`), new 400 cases (`test`) and second 160 cases (`confirm`). Each results table stores predictions and original candidate order. Each scores table stores the three scoring inputs for every legal operation, including the missing-information option. Each nominated table stores the revised order and final answer.
- Column suffix 3 limits the verifier to the top three legitimate operations. Suffix 0 enables every legal operation. Both allow a missing-information decision. `original` is the 3.0B.4 stock selector, `steps` verifies the operation using question features, `same` adds candidate pairs at the same cutoff and `paired` uses the separately tuned cutoff. Only `nominated` changes the first-stage ranking.
- In the scores files, `encoder_ms` is a single text-pair encoding time. The unknown row stores the two components of the missing-information estimate. Training and evaluation used cached representations. No latency sample represents a complete agent turn.
- In [reuse.csv](reuse.csv) folds 0 and 1 use complementary sets of 50 examples from a separate domain. Fold 2 contains all 100. The example supplies an operation only. The current request supplies the record and all operands.

## Reproduce from the earlier research labs

Complete the [3.0B.4 protocol](../frontagent-minilm-goals/README.md) including its corrected run. Use the same trusted local environment and absolute paths to PREVIOUS_LAB, COVERAGE_LAB, EDIT_LAB, OPT_LAB, GOAL_LAB, B_MODELS and optionally B_DEPS. Required previous arrays include the stock development states and corrected stock trial states. Point VERIFY_LAB at a fresh empty directory outside the checkout. Use the pinned CPU dependencies of [3.0A+](../frontagent-wsp/requirements.txt). Check exit statuses and stop on errors.

In a PowerShell session at the checkout root, create the synthetic questions. The Node audit uses the framework's existing scope, arithmetic and expression checks. It produces the human-readable question archive separately from the model inputs.

```powershell
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
$env:MKL_NUM_THREADS = '1'
$src = 'scripts/research/frontagent-candidates'
Get-ChildItem $src -File | Where-Object Extension -In '.py','.mjs' | Copy-Item -Destination $env:VERIFY_LAB
Copy-Item -LiteralPath "$env:COVERAGE_LAB/data.mjs","$env:OPT_LAB/serial.py" -Destination $env:VERIFY_LAB
node "$env:VERIFY_LAB/unseen.mjs"
node "$env:VERIFY_LAB/confirmation.mjs"
node "$env:VERIFY_LAB/audit.mjs"
Set-Location -LiteralPath $env:VERIFY_LAB
```

All remaining commands run inside VERIFY_LAB. The serial launcher waits for 2,770 MiB of free RAM before each child. The model runs with one CPU inference thread. If the RAM guard interrupts a run, the pair encoder can resume from its last local checkpoint. Restart with a clean lab if any input, code or asset changes. Do not import caches from untrusted sources.

```powershell
python -B -u serial.py pairs.py:fit pairs.py:tune verify.py:tune assess.py
python -B -u serial.py structure.py:tune calibrate.py alignment.py:tune
python -B -u serial.py select_rules.py:screen select_rules.py:freeze
```

Verify the resulting lock.json against the archive before evaluating the new bank. The earlier lab contributes 912 references plus 800 examples for fitting. Only the remaining 960 older examples select the settings. `verify.py` checks that the original selector exactly reproduces the saved choices and rankings on both the tuning and regression sets.

```powershell
python -B -u serial.py pairs.py:prior verify.py:prior structure.py:prior alignment.py:prior
python -B -u serial.py pairs.py:first:test pairs.py:test verify.py:test structure.py:test alignment.py:test
python -B -u serial.py judge_candidates.py:prior judge_candidates.py:test pairs.py:first:examples reuse.py
python -B -u serial.py nominate.py:freeze
```

The second lock, nomination.json, fixes the revised shortlist after evaluating the first new bank. The nomination weight is selected on the same 960 development cases by worst-category coverage, total coverage and then smallest step contribution. Only the confirmation set is fresh for that change.

```powershell
python -B -u serial.py pairs.py:first:confirm pairs.py:confirm verify.py:confirm structure.py:confirm alignment.py:confirm
python -B -u serial.py judge_candidates.py:confirm nominate.py:confirm nominate.py:prior nominate.py:test
python -B replay.py
```

All legal candidates were encoded individually so both evaluation widths could use the same evidence. The shortlist calculation masks all scores outside its permitted set before choosing an operation or applying the sufficiency check. An intervention replaces excluded scores with extreme values and requires identical decisions. Encoding all alternatives is a benchmarking expense. No production runtime, permissions or model weights changed.
