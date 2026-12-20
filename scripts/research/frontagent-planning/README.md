# FrontAgent 3.0B.8 planning experiment

[Results and decision](../../../docs/evidence/frontagent-planning-3-0b8.md) · [Previous comparison](../frontagent-transfer/README.md)

Run from the Frontbase repository root with Node 26 and Python 3.11. Keep Python assertions enabled.

```powershell
python -B scripts/research/frontagent-planning/replay.py
node --test --test-concurrency=1 scripts/research/frontagent-planning/plan.test.mjs
```

The first command checks file fingerprints, reproduces B.7, regenerates the questions and prompt menus, checks the archived outputs against their input digests, and scores them in a temporary directory. Use `--export <new-directory>` to keep the regenerated inputs, per-question plans, selected sources, intermediate calculator results, rejected outputs and timings. Passing the replay verifies the evidence. Qualification requires 19 of 20 per category in **each** of the two evaluation banks and no wrong sources.

## Live replication

Use a built checkout with the Playwright test dependency and the [local browser fixtures](../../../docs/guides/frontagent-browser.md). Set `CHROME_EXE` to the Chrome executable, `B_MODELS` to the directory containing the pinned `lfm350.gguf`, `mini.onnx` and `mini.tokenizer.json`, and optionally `B_DEPS` to a local directory with NumPy, tokenizers and onnxruntime. Model assets stay outside Git. Use an idle machine, preferably with at least 4 GiB available. Keep other builds stopped.

```powershell
$run = Join-Path $env:TEMP ("frontagent-plans-" + [guid]::NewGuid())
python -B scripts/research/frontagent-planning/replay.py --measure --export $run
```

The encoder runs in its own process and exits before the first browser session. The launcher is reused from B.6. Every browser job checks for free memory, uses one Mini model, 4,096 tokens and six threads, and closes on pressure. OS memory can change faster than the sampling interval. The tightened guards are used for all reruns. A fresh measurement may differ with browser version and host load. Never overwrite archived responses with rerun outputs.

## Boundaries

- `prepare.py` fixes the historical sample by question ID. `fresh.mjs` writes questions separately from the scoring key. The runner reads only IDs and texts, plus a synthetic example for the analog pilot.
- `materials.mjs` and `retrieve.py` rank examples from disjoint old banks using the stock quantized MiniLM encoder. Only the analog pilot receives a retrieved example.
- `plan.mjs` isolates one source, constructs the finite output language, parses the result, then calls the existing integer calculator at most twice. No generated code runs. Quantity order is fixed. This experiment tests operation choice under a constrained schema.
- `boundary.mjs` demonstrates the explicit, caller-authorized task contract. The caller has to recognize the task and enforce permissions. This prototype cannot determine that a real chat turn is authorized. Unrelated chat stays with the existing router.
- `score.mjs` and `audit.mjs` distinguish exact model choice, guarded outcome, rejected guesses, source correctness and oracle coverage. The old rule checker and a simulated rule agreement policy are diagnostics. They do not participate in Mini's decisions.

- After evaluation, `paired.mjs` holds the wording fixed across two additional conditions to test the effects of integer filtering and operand values. These diagnostic runs have no role in qualification.
