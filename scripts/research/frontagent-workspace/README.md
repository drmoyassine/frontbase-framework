# 3B.4 workspace qualification

Run from the repository root after building the agent and backend. Use the [existing browser prerequisites](../frontagent-listing/qualification/README.md). Nothing here needs a real workspace secret. The fixture migrates an in-memory SQLite database, publishes a profile and creates pages. The browser uses the ordinary workspace tool endpoint. The hosted checks use local streaming doubles for provider transport.

## Policy and host checks

Set `LAB4` to an empty scratch directory outside Git. Use Node 26 and a PowerShell that redirects to UTF-8. Check each exit code before continuing.

```powershell
$d = 'scripts/research/frontagent-workspace'
node "$d/qualification.mjs" > "$env:LAB4/qualification.txt"
node "$d/integration.mjs" > "$env:LAB4/host.txt"
node "$d/transforms.mjs"
node packages/backend/test/workspace-agent-profiles.mjs
pnpm.cmd --dir packages/console exec vitest run --maxWorkers=1 src/components/agent/workspaceDialogue.test.ts
```

The 2,000 cases reuse the earlier independent bank as a regression suite. An ordinary direct reply may proceed through Smart. Reasoning checks score the routing decision, not the math result. The 1,200 list cases come from the final 3B.3 bank. API responses are cached once per resource in the routing replay. The independent integration sequences include actual list, detail, review, write, replay, privilege and large-layout checks. Only the temporary database is changed.

## Browser comparison

Use Windows, Chrome, Python with NumPy and the local model files. Set `B_MODELS` to the directory with `lfm230.gguf`, `lfm350.gguf`, `vl.gguf`, `mmproj.gguf`, `mini.onnx` and `mini.tokenizer.json`. Set `Q_STOCK` to the original pinned Qwen3.5-0.8B Q4_K_M file and `CHROME_EXE` to Chrome. For the historical Qwen comparison only, either supply the pinned research file as `$env:LAB4/horizon.gguf` or provide the [Q.5](../frontagent-qwen/) tensor inputs bf12.bin, bf13.bin and bf14.bin in a sibling sprint30q5 directory. The launcher checks the hash and never distributes weights.

```powershell
$env:SOURCE_ROOT=(Get-Location).Path
$env:PYTHONPATH=(Join-Path $env:SOURCE_ROOT 'scripts/research/frontagent-qwen')+';'+$env:PYTHONPATH
$env:FB_QWEN_FILE=Join-Path $env:LAB4 'horizon.gguf'
$env:Q_LAB=$env:LAB4
python -B -u "$d/serial.py" pilot nano
python -B -u "$d/serial.py" candidate nano
python -B -u "$d/serial.py" final nano mini vision qwen
node "$d/report.mjs"
python -B -u "$d/serial.py" product nano mini vision qwen
node "$d/product.mjs"
```

The serial supervisor waits for three free-memory samples. Chrome closes below 2,700 MiB available. Re-run the interrupted phase and model with the same directory and source. Completed model trials have a prompt-set checksum. The ten source checks run again against newly created IDs. Use an empty directory for a different revision or prompt set.

The two Nano pilots use different small samples. Only the final comparison uses all four profiles with the frozen [answer grader](../frontagent-listing/second-pass.mjs). Each model sees the same 40 questions under its ordinary prompt and a shorter alternative, fresh and after an interrupted read. The Vision alternative requests one sentence. Order is deterministic, decoding is greedy and the trial runner asserts no prefix reuse. [Instrumentation](instrument.mjs) suppresses the later literal-word shortcut only in the generator experiment. It never feeds the expected answer to the model.

The product pass enables the shortcut and uses stock Qwen. The warm-up verifies that each real model starts at 4K and six threads. The scored tasks should resolve before generation. Each read is checked against the expected operation and page ID before dispatch. Compare [model replies](replies.jsonl), [scores](results.json) and [integrated results](product.json). Add `--save` to the report commands only to replace the checked-in evidence.
