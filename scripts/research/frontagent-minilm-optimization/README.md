# FrontAgent MiniLM attribution and continuous edits

Local synthetic arithmetic operation selection under an authorized record filter. Read the [protocol](protocol.md) and [evidence](../../../docs/evidence/frontagent-minilm-3-0b3.md). No experimental files are needed at runtime.

## Replay without downloading a model

Run `python -B scripts/research/frontagent-minilm-optimization/replay.py` with Python 3.11 and assertions enabled. This needs only the standard library and the neighboring 3.0B.2 tables. It checks sources, allowed answers, missing-data decisions, the search ranking, individual development hits, prior regression counts, saved intervention identities and the fresh paired comparison. Replay checks recorded decisions. Reproducing hidden-state measurements requires running the model.

Run `python -B scripts/research/frontagent-minilm-optimization/matched.py` for the separate post hoc paired diagnostic. With the generated reserved.json present the script also validates the premise matches against the frozen input digest.

## Reproduce on CPU

Use the isolated trusted [3.0B.2 lab](../frontagent-minilm/README.md) after completing its protocol. Keep its environment and absolute paths to PREVIOUS_LAB, COVERAGE_LAB, EDIT_LAB, B_MODELS and optionally B_DEPS. Set OPT_LAB to a new writable disposable directory. Copy this directory's Python and JS files there. Use separate disposable labs for each independent replication. The two support files in the first command are from the 3.0B.1 lab.

In the checkout, generate and audit the reserved bank. The independent generator checks the arithmetic and verifies that changing the order of records leaves the selected source unchanged. Missing or ambiguous rows and duplicate IDs must fail closed.

```powershell
Copy-Item -LiteralPath "$env:COVERAGE_LAB/bank.mjs","$env:COVERAGE_LAB/data.mjs" -Destination $env:OPT_LAB
node "$env:OPT_LAB/reserved.mjs"
node "$env:OPT_LAB/audit.mjs"
```

To reproduce the retrospective, copy factorial.py and attribute.py to the disposable EDIT_LAB, change to that directory and run them in that order. The first computes 32 predictions per question using eight serial attention configurations and shared final operations. The second performs the variance decomposition, PCA, template-level uncertainty estimates, minimal intervention search and exact five-factor Shapley analysis. Copy cells.csv, changes.csv, drop-one.csv, effects.csv and pca.csv from its attribution directory to OPT_LAB. These published aggregate files can instead be copied directly if skipping the retrospective.

Run the following from OPT_LAB. Check each exit code. The launcher waits when memory is low and retries interrupted jobs in fresh processes. Redo incomplete jobs separately after memory recovers. Keep BLAS and ONNX single threaded. The 2,304 MiB guard samples free RAM, so leave room for other programs.

```powershell
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
$env:MKL_NUM_THREADS = '1'
python -B serial.py sweep.py:stock sweep.py:prior sweep.py:half sweep.py:weak6 sweep.py:weak5 sweep.py:pair46 sweep.py:pair56 sweep.py:low4 sweep.py:mild
python -B serial.py score_grid.py:first.csv refine.py:shrink refine.py:blend refine.py:tune
python -B verify_graph.py pin
python -B serial.py verify_graph.py:stock verify_graph.py:prior verify_graph.py:candidate verify_graph.py:shuffled verify_graph.py:raw
python -B verify_graph.py pack
python -B replay.py
python -B matched.py
```

The pin step records the new selection before model qualification. Keep the generated CSV files in their original byte format while reproducing the lock. The release evidence contains only synthetic cases, predictions and measurements. No graph, tokenizer, activation cache or deployment state is included.

## Reading the evidence

- `layers.csv` uses the leading 12 reference principal axes and the average relative change in five centered token or pooled states per question. The unedited layer 3 is a negative control. The prior trace isolates the attention edits, before the optional final scale.
- `search.csv` records all measured configurations. Layer values multiply the standardized gains before requantization. Scale is the exponent on the reference channel gain. Bias is left unchanged during continuous search since centering cancels a final additive constant. Each hit string is in the development row order of `decisions-dev.csv`.
- `reserved.csv` contains the five blind decisions per question. The source identifier is recorded separately from the operation. Gate scores at or above 0.44 decline the question. A score is not a probability. `graphs.csv` records changed coordinates, graph identities and timing samples, which depend on system load.
- `changes.csv` separates examples fixed and broken by the older edit. Minimal sets are sufficient to change correctness relative to stock. They can produce different wrong answers. The Shapley columns average marginal effects over every edit ordering. Interaction shares describe within-question variance across all configurations. They do not estimate the fraction of errors in deployment.
