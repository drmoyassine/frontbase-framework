# FrontAgent 3.0B.7 transfer check

[Measured results](../../../docs/evidence/frontagent-transfer-3-0b7.md) · [Frozen candidate](../frontagent-hybrid/README.md)

Run from a built Frontbase checkout at this revision. Use Node 26 and Python 3.11 with assertions enabled. The replay uses the standard Python library. It never downloads a model or contacts a live workspace.

```powershell
python -B scripts/research/frontagent-transfer/replay.py
```

Add `--export <new-directory>` for full inputs, results, and per-question errors. The exported directory must be new. A zero exit code indicates that the result was reproduced. Each printed qualification decision is independent of the replay exit code.

For a fresh serial encoder measurement set `B_MODELS` to the local directory with the two pinned MiniLM files. Make NumPy, tokenizers and CPU ONNX Runtime available to Python, or set `B_DEPS` to their directory. Then use `python -B scripts/research/frontagent-transfer/replay.py --measure`. This verifies nominations against the recorded file while ignoring elapsed time. The encoder uses one CPU thread. The original runner waits for memory and aborts a pass on pressure. Use an idle machine with at least 4 GiB available before starting and avoid concurrent builds.

To regenerate the separate browser reference from the unmodified checkout, set `CHROME_EXE` and point `B_MODELS` to the existing [browser fixtures](../../../docs/guides/frontagent-browser.md). Use a fresh directory for the following logs, and leave the archived live.jsonl untouched.

```powershell
$lab = Join-Path $env:TEMP ("frontagent-compare-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $lab
foreach ($id in 'nano','mini','vision') {
  node --expose-gc scripts/test-frontagent-profiles.mjs "$env:B_MODELS" --catalog --system1 $id *> "$lab/$id.log"
  if ($LASTEXITCODE) { throw "Incomplete profile run" }
}
Copy-Item scripts/research/frontagent-transfer/capture.py $lab
Push-Location $lab
python -B capture.py
Pop-Location
```

## Data and controls

- `frozen.json` pins the eight candidate inputs copied to a temporary directory. The project Git tree for 3.0B.6 is also checked. The routing code and weights are unchanged. Existing console and agent dependencies must already be built.
- `banks.py` joins historical scorer keys to archived decisions. `legacy.jsonl` retains only the bank, case ID, original category, prompt, operation, answer and named row from the generated 3.0B through 3.0B.3 inputs. The old labs are unnecessary. The remaining prompts come directly from the original repository archives. No prior decision or label is an input to the encoder.
- `prepare.mjs` generates 3,520 raw inputs plus 1,044 named-row variants after the original isolation function and 93 catalog turns. It checks source identity after swapping rows, changing decoy numbers, duplicating names and dropping a target. `nominations.csv` records the MiniLM and feature-based choice and top three candidates for every input. Frozen binding uses only these fields and the original request.
- `judge.mjs` calls the original binder and fixture tools, then opens the scorer fields. Old operation names and exact numbers must match. On insufficient information the benchmark credits a clarification with no execution. For sourced requests the ID must match even when arithmetic results coincide. Wrong-source counts include requests for unrelated lists. Missing identity is an error, never an inferred match. A matching calculator answer counts as internal computation.
- `live.jsonl` contains synthetic output from the unchanged production-code harness on a disposable local fixture. Each model ran once. Candidate calls were evaluated in a separate read-only fixture with the full or empty grant scope. Only exact page lists and an ID-bound page title can map to those corresponding workspace reads. No fallback is silently substituted. Control turns grant no tools.
- `analyze.py` reports the three views separately. CSV hashes cover outcomes and the test order. Timing never decides correctness. The pass condition is at least 95% in each category with zero wrong-source selections. The 93 turns repeat the same 31 turns across models, and the historical suites have repeated patterns. Treat neither as independent field sampling.
