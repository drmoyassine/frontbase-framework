# MiniLM weight experiments

[Protocol](protocol.md) · [Results](../../../docs/evidence/frontagent-minilm-3-0b2.md) · [Previous study](../frontagent-coverage/README.md)

Use `python -B scripts/research/frontagent-minilm/replay_wsp.py` for offline replay in Python 3.11. Leave assertions enabled. The CSVs contain synthetic operation IDs, counts and timings. The replay checks scores and cohort sizes, graph identity across banks, the frozen threshold, source consistency on the qualification bank, and paired uncertainty. Model-free replay does not recompute tensor activations.

## Isolated replication

Use the two sibling lab directories from the [previous instructions](../frontagent-coverage/README.md) through Node fixture generation. Only the fixture scripts and the Python sources are required in the two prior labs. Start with the pinned `mini.onnx` and `mini.tokenizer.json` from [assets.json](../frontagent-wsp/assets.json). Use NumPy, tokenizers, ONNX and ONNX Runtime versions from [requirements.txt](../frontagent-wsp/requirements.txt). No GGUF, browser, GPU or LFM download is needed. Use an isolated Python environment or put the pinned dependencies in `B_DEPS`. Set these PowerShell environment variables to absolute local paths.

| Variable | Path |
| --- | --- |
| PREVIOUS_LAB | 3.0B lab with retrieve.py, valid.json, hold.json, pilot, refine and challenge banks |
| COVERAGE_LAB | Disposable 3.0B.1 lab with retrieve1.py, bank.mjs, data.mjs, cards.json, transfer and checkset banks |
| EDIT_LAB | Empty disposable 3.0B.2 lab with copies of this directory's Python and JS scripts |
| B_MODELS | Folder containing the two verified model files |

Use only writable disposable labs. Run the following in the Frontbase checkout. The generator writes the new bank in the coverage lab and copies it into the edit lab. The audit checks source swaps, missing rows, ambiguous names and all legal integer expressions.

```powershell
node "$env:EDIT_LAB/fresh.mjs"
node "$env:EDIT_LAB/check.mjs"
```

Run each remaining command from the edit lab. Start with at least 3 GiB free. Stop on any failure. Keep Python assertions on, use trusted local scripts and discard all generated arrays between independent replications. The feature cache holds development activations. All graph edits run in memory, with one encoder session at a time. The original model files stay unchanged.

```powershell
python measure.py
python directions.py
python edit.py probe
python edit.py stock scale scale_random heads opposite missing late early
python iterate.py
python regress.py stock scale late combined modest last stronger facts
python confirm.py
python balance.py
python pack.py
python verify.py
python replay_wsp.py
python proof.py
```

The first trace exports six layers. The head probe reads the inputs to the attention output matrices in a separate session. The output screen simulates edits using fixed activations and the real edited graphs are checked against the simulations for the normalization-only variants. The shortlist includes stock and all targeted edits scoring at least 315/400 on the challenge. The ranking rule and the choice of the best edited comparator are in [regress.py](regress.py). Freeze the choice and the generator before running confirm.py. The confirmation step includes separate memory diagnostics after all qualification choices are recorded. The later balance.py check reverses the half-library assignment. Its balanced.csv records results for each case with a matching pattern present and absent. The verification checks all stock rankings against 3.0B.1 with the same 912 examples. Five standard-library tests check rejection of mutations.

`screen.csv` contains layer and simulated transformation results. `dev.csv` and `regress.csv` contain the previous 400 and 560 decisions per tested variant. `runs.csv` records serialized graph fingerprints, edit specifications and changed coordinate counts. `final.csv` records the 400 new cases, chosen operations, first through last legal operations in ranked order, missing-information scores, encoding times in ms and the separate example-reuse probes. Timings depend on concurrent CPU load. The 0.44 cutoff applies to the missing-information score. It is not a calibrated probability.
