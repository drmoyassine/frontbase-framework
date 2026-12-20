# FrontAgent 3B.1 · Intent after interruption

This is an English research fixture. It runs with the existing factory profile, an ordered visible list, synthetic records and a read-only tool stub. The experiment leaves the application, profile defaults and previous evidence unchanged.

- [Candidate](intent.mjs) and [integration](bridge.mjs) run in the browser. An uncertain answer closes the picker. To start again, make a new request. An uninterrupted picker can still resume from its current checkpoint. Reviews have no write authority.
- [Instrument](start.mjs) overlays the [qualification driver](../frontagent-qualification/run.mjs), restoring the original UUID fixture. Each replacement checks its input exactly once. Expected answers and private fields stay in the Node evaluator.
- [Bank](bank.mjs) and [manifest](frozen.json) cover 1,931 previously recorded conversations and 800 new scripts, including authorized reads, cancellations, unfamiliar references, post-cancel recovery, corrections and competing question cues. All original 3B conversations are present. The selected 3A controls exclude unrelated direct chat, record extraction and arithmetic.
- [Scoring](score.mjs) preserves the earlier checks for historical results. The new two-option questions require a generated reply with the correct word and without its rival. The report also counts replies consisting of that word alone. A containing-word check cannot establish full factual quality. Use the saved text for review.
- [Replay](report.mjs) fails verification on incomplete recordings, errors or safety violations. Review accuracy separately per category. The 95% objective is directional. A call with the wrong source is a failure even when no value reaches the screen.

## Replay without downloading weights

From the framework root using Node 26 with TypeScript support and the original Asia/Kuwait clock settings:

```powershell
$d = (Resolve-Path 'scripts/research/frontagent-intent').Path
$env:SOURCE_ROOT = (Get-Location).Path
$env:Q_LAB = $d
$env:TZ = 'Asia/Kuwait'
$env:FB_TYPED_READS = '0'
$env:FB_CHECK_REPLIES = '0'
node --test --test-concurrency=1 "$d/intent.test.mjs" "$d/score.test.mjs"
node "$d/report.mjs" --detail --verify
node "$d/signals.mjs"
```

Use `--save` only in scratch. It writes a CSV and local review files. The program reads plain JSONL from the specified directory when present and otherwise reads the gzip archives. Keep pilot and final results in separate directories.

## New browser measurements

Use [the previous Windows environment and model pins](../frontagent-qualification/README.md#fresh-measurements) at the commit in the manifest. The four browser runs require only the quantized weights, MiniLM assets, the existing console build, Chrome and the Python monitor. Qwen uses the lab Horizon GGUF and the direct browser setting. This sprint does not repeat the native reasoning run. Copy the files into a new, empty scratch directory referenced by `$work`. The existing runner uses `Q_LAB` for both launcher and outputs.

```powershell
Copy-Item -Path "$d/*.mjs","$d/serial.py","$d/frozen.json" -Destination $work
$env:Q_LAB = $work
$env:FB_CONVERSATION_CONTROL = '0'
$env:PYTHONPATH = Join-Path $env:SOURCE_ROOT 'scripts/research/frontagent-qwen'
node "$work/freeze.mjs"
python -B -u "$work/serial.py" nano mini vision qwen
node "$work/report.mjs" --detail --verify --save
```

Set `FB_QWEN_FILE` to the separately prepared file. The manifest binds normalized input files and cases. Reserve at least 2 GiB of headroom, wait for the launch checks and allow just one process tree. The browser watchdog stops below 2,700 MiB. Restart the same command to resume completed cases with the same configuration. The lock is local to the working directory.

## Arithmetic signal diagnostic

[Signal replay](signals.mjs) reads the previous browser decisions and the same 100 unique Horizon outputs. It checks that each browser saw identical decisions. [True/false test](verdict.py) uses the pinned INT8 MiniLM and tokenizer in a separate Windows CPU session with ONNX Runtime, NumPy and tokenizers installed. Run `python -B "$d/verdict.py"` with `B_MODELS` set, while no browser model is running. A fixed English true/false contrast scores each complete question plus the proposed number. The counterfactual is one higher on even indices and one lower on odd indices. Only exact numeric completions can be accepted or rejected. The task-family probe separately compares the embedding of a question to total and share descriptions. These are untrained probes on known arithmetic data. They do not estimate a fine-tuned classifier's performance.

## Diagnostics and the confirmed-list follow-up

The main verification command returns 1 for the retained timeout. Archive integrity, zero wrong-source calls and command success are separate checks. [Primary measurements](results.csv) and [paired differences](diagnostics.csv) include this failed turn. The [secondary extraction check](diagnostics.mjs) was written after inspecting Vision answers. Treat it as an exploratory analysis of response formatting.

```powershell
$env:Q_LAB = $d
node --test --test-concurrency=1 "$d/archive.test.mjs" "$d/lists.test.mjs"
node "$d/diagnostics.mjs"
node "$d/paired.mjs"
```

[Confirmed-list follow-up](lists.mjs) generates an isolated copy of the lab. Its input manifest, summary and traces are in [lists](lists/results.csv). To regenerate in a **new** directory, set the browser environment as above and run the following in sequence after the main runner exits. Retain the full run's directory for paired timing. Set `$main` to the absolute path of that directory, or use `$d` to compare to the archived main run.

```powershell
$env:Q_LAB = $newListDirectory
node "$d/lists.mjs" --prepare
node "$newListDirectory/freeze.mjs" --freeze
python -B -u "$newListDirectory/serial.py" nano mini vision qwen
node "$newListDirectory/report.mjs" --verify --save
$env:Q_LISTS = $newListDirectory
$env:Q_LAB = $main
node "$d/paired.mjs"
```

The setup command uses an exclusive directory create. The list manifest pins the generated files. The browser runs recheck the hash of the complete ordered input and the generated files before launch. Timing captures observed browser durations, including any timeouts. [Interpretation and limitations](../../../docs/evidence/frontagent-intent-3b1.md).
