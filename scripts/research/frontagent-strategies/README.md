# FrontAgent 3.0C and 3.0D experiments

[Results and decision](../../../docs/evidence/frontagent-correction-strategies.md) · [Original protocol](../../../docs/plans/frontbase-agent-consolidation.md#30c-correction-screen)

## Replay

Run from the root of a Frontbase checkout with Python 3.11, assertions enabled, and Node 26. Replaying the saved decisions does not start inference, fetch weights or call an external service.

```powershell
python -B scripts/research/frontagent-strategies/replay.py
```

Supply `--export <new-directory>` to retain the reconstructed questions, keys and compact trial records. The replay regenerates the fixtures, checks the files against pre-run fingerprints, reconstructs the model inputs and verifies each decision against its allowed outputs. Each sampled answer is bound to an item ID, phase and prompt digest. A successful exit means that the evidence reproduced. Accuracy and source selection have separate acceptance criteria.

- `screen.py` constructs the correction screen. `policy.mjs` reuses the B.8 calculator, grammar and row isolation. `grade.mjs` measures correctness, fixes, broken answers, guesses, needless clarification and timing. `audit.mjs` checks rival-only output coincidences and compares paired text decisions.
- `d-screen.py` and `d-fresh.py` build the eight-strategy forced-choice banks. `baseline.mjs` is the archived pilot implementation. `strategies.mjs` imports it and adds direct selection of option text. The pilot manifest refers to the original filename. Each prompt sees one preassigned strategy or the direct control. No model chooses a strategy in this experiment.
- `supplement.mjs` renders two-color PNG inputs in memory and presents short dialogue and creativity tasks. Read [the rating rules](rubric.md) first. The rating key uses hashes of item ID and answer, so the same answer in both arms receives the same rating.

## New measurements

Install the existing workspace dependencies and build the browser packages. Set `CHROME_EXE` to Chrome and `B_MODELS` to the [local model directory](../../../docs/guides/frontagent-browser.md) containing `lfm350.gguf`, `vl.gguf` and `mmproj.gguf`. Set `LLAMA_SERVER` to a locally verified CPU executable from [llama.cpp b13513](https://github.com/ggml-org/llama.cpp/releases/tag/b13513). The Windows CPU x64 ZIP used here had SHA-256 `a831d156f8834afa32381dfbad2ff6c831e03a82bd73eff2ba64dd8acc269907`. These files are not included. No changes to Frontbase model configuration are needed.

```powershell
$run = Join-Path $env:TEMP ("frontagent-strategies-" + [guid]::NewGuid())
python -B scripts/research/frontagent-strategies/replay.py --measure --export $run
```

Use an idle machine with at least 4 GiB available before starting. Keep other builds stopped. Each local CPU job uses a single slot and a random per-process credential on loopback. It inspects context and thread count before warm-up. Chrome runs the existing B.6 launcher and B.8 wllama completion path. The runners process one model at a time. They sample free physical RAM and exit on pressure. Sampling cannot guarantee a hard floor. To resume an interrupted measurement, pass `--measure --resume-from $run --export $newRun` with a new output path. Only trial logs are copied. Prompt hashes are verified against reconstructed inputs. Keep browser and native logs separate.

Fresh free-text answers need new ratings. Run `node "$run/supplement.mjs" --score dialogue` to print unique answers without condition labels. Save a mapping of answer codes to 0 or 1 in `$run/ratings.json` before unmasking, then run `node "$run/supplement.mjs" --score dialogue --rate`. Do not reuse historical ratings on new answers or infer a general release decision from a small screen.
