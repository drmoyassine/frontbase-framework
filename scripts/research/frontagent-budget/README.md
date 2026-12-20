# Measuring FrontAgent reasoning budgets

[Protocol](protocol.md) · [Report](../../../docs/evidence/frontagent-budget-3-0b.md)

Run `python scripts/research/frontagent-budget/replay.py` in the checkout to recalculate the paired scores and check the retained decision tables. It uses the standard library. These tables contain synthetic case IDs, decisions, resource measurements and timing. Replaying them does not run a model.

## Inference replication

Use a fresh local directory outside the checkout for each replication. From this folder copy the research scripts into it. Also copy `data.mjs`, `freeze.mjs`, `launch.mjs`, `paired.csv`, and `assets.json` from the sibling [WSP lab](../frontagent-wsp/README.md). Follow that lab's Windows setup for the pinned Python requirements, built workspace, local Chrome, MiniLM and stock Mini GGUF only. Use an isolated Python environment. Set `B_MODELS` and `WSP_MODELS` to the same directory containing the three verified files from assets.json, and `CHROME_EXE` to the local Chrome executable. `B_DEPS` can point to the Python dependencies. All model trials are serial. Start with at least 3 GiB free. Do not import untrusted feature caches. Discard the lab's generated arrays before changing the encoder or preprocessing.

Run the Node commands from the checkout using the absolute lab path in `$lab`. Use Node 26.7 or compatible with module hooks and TypeScript stripping. In PowerShell, redirect output with UTF-8 encoding. A nonzero exit code means the block is incomplete.

```powershell
node "$lab/data.mjs" --data
node "$lab/freeze.mjs"
node "$lab/banks.mjs" --pilot
node "$lab/fresh.mjs"
node "$lab/challenge.mjs"
node "$lab/validate.mjs"
```

Run the Python tools from the lab. First use `python development.py`, `python transfer.py`, `python sensitivity.py`, `python family.py`, `python regress.py` and `python contrast.py` in that order. The frozen MiniLM encoder runs serially. The support set has labeled examples. The lookup weights discount correlated examples via a fixed regularized similarity matrix. This is supervised retrieval, with unchanged base model parameters. The comparison among 22 similarity settings is exploratory.

Then run the pilot from the checkout.

```powershell
$model = Join-Path $env:B_MODELS 'lfm350.gguf'
node "$lab/launch.mjs" $model pilot budget | Out-File -Encoding utf8 "$lab/pilot.log"
```

From the lab use `python report.py pilot` and `python screen.py pilot refine`. For clean reruns use a complete pilot log. The scorer supports the original documented interruption only if there is also a separate four-question missing-data repeat with matching input digest and Chrome version. A new interruption requires a new run. Run the following command from the checkout.

```powershell
node "$lab/launch.mjs" $model refine refine | Out-File -Encoding utf8 "$lab/refine.log"
```

From the lab run `python report.py refine`, `python compare.py refine`, `python screen.py challenge` and `python route.py`. Then from the checkout run the frozen subset.

```powershell
node "$lab/launch.mjs" $model ambiguous route | Out-File -Encoding utf8 "$lab/ambiguous.log"
```

Finish in the lab with `python qualify.py` and `python replay.py`. Use `python paired_stats.py` for paired template resampling and `python metrics.py` for timing. Run `python verify_tables.py` from the lab to check retained decisions against regenerated inputs. Run labels and arithmetic checks from scratch when any question changes. Timing depends on machine load and power state. All paths are local and operate exclusively on invented arithmetic examples.

### Historical checker supplement

This secondary analysis keeps the 400-question outcome fixed. After collecting the routed requests above, run the following from the checkout to identify cases the old checker could not decide or for which it proposed an illegal action. The analysis reuses the existing three decisions on overlapping cases and reruns all three arms on the remaining subset.

```powershell
node "$lab/control.mjs"
node "$lab/launch.mjs" $model pending route | Out-File -Encoding utf8 "$lab/pending.log"
```

From the lab, run `python unresolved.py --collect`. For a model-free replay in the checkout use `python scripts/research/frontagent-budget/unresolved.py` without the collection flag. No historical rule output feeds the model or the router.
