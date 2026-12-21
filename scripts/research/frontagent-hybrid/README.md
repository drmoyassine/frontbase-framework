# MiniLM and Mini hybrid experiments

This research directory exercises the existing 4K wllama runner and a synthetic application. Production imports none of these modules. See [results and limits](../../../docs/evidence/frontagent-hybrid-3-0b6.md).

## Replay the measurements

Use a built checkout with Node 26 and Python 3.11 or newer. Run from the repository root.

```powershell
python -B scripts/research/frontagent-hybrid/replay.py
```

This verifies the protocol hashes, regenerates the synthetic inputs and independent answer keys in a temporary directory, replays all measured model decisions and checks the resulting dispositions, arguments, record IDs, values and traces. The replay also changes the order and contents of unrelated records, revokes access and tests missing and duplicated targets. It runs the shipped dispatcher, grants, calculator and the parser from WorkspaceView with the console's OpenUI library. Page, preference and task data are local fixtures. Each fixture has one authorized workspace, six unique names, two ambiguous matches and same-name cross-workspace decoys. There is no write handler.

The first three conditions propose actions. The next two execute them. Testing an arithmetic or UI route does not establish that the model can produce the number or component. An independent paired probe checks those outputs directly, alternating whether the suggestion or the unassisted prompt goes first. Only the operation name is suggested. The grammars restrict output to integers or one UI statement with two strings. Answers and record values are never supplied to the models.

## Repeat inference

Make an **empty** scratch directory and copy these source files into it. Leave the archived measurements in the repository. Resolve the absolute path of the project and install Python dependencies outside the checkout. No models are downloaded by these scripts.

```powershell
$repo = (Get-Location).Path
$lab = Join-Path $env:TEMP ("hybrid-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $lab
Get-ChildItem scripts/research/frontagent-hybrid -File |
  Where-Object { $_.Extension -in '.py','.mjs' -or $_.Name -in 'catalog.json','extended.json' } |
  Copy-Item -Destination $lab
$env:B_MODELS = 'C:\path\to\models'
$env:WSP_MODELS = $env:B_MODELS
$env:CHROME_EXE = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:OPENBLAS_NUM_THREADS = '1'
$env:OMP_NUM_THREADS = '1'
$env:GOMAXPROCS = '2'
$env:RAYON_NUM_THREADS = '2'
Push-Location $lab
python -B cases.py
python -B qualification.py
python -B serial.py route.py:dev:initial route.py:dev:revised route.py:test:gate
Pop-Location
foreach ($run in 'dev-initial','dev-revised','test-gate') {
  $bank,$mode = $run.Split('-')
  node --expose-gc "$lab/launch.mjs" "$env:B_MODELS/lfm350.gguf" $bank $mode
  if ($LASTEXITCODE) { throw "Resume after checking free memory and logs" }
  node "$lab/score.mjs" $bank $mode
  if ($LASTEXITCODE) { throw "Invalid result" }
}
node --expose-gc "$lab/outputs.mjs" "$env:B_MODELS/lfm350.gguf" test outputs
if ($LASTEXITCODE) { throw "Check the generation probe" }
node "$lab/grade.mjs"
```

Run one pass at a time. Allow at least 3,340 MiB free before browser startup. Exit on pressure and resume the same bank with the same inputs. The browser stops below 2,200 MiB of sampled available RAM. The memory guard is sampled and cannot reserve memory. The Liquid model file is `lfm350.gguf` with SHA-256 `7e6f72643caafc9a68256686638c4d7916f2cec76d1df478d4c3ddcd95a6aed4`. The exact hashes for `mini.onnx` and `mini.tokenizer.json` are in route.py. Use CPU ONNX Runtime with NumPy and tokenizers. MiniLM runs in Python with a single inference thread. Mini runs at 4,096 tokens with six CPU threads in isolated Chrome. Warm decisions exclude startup and model loading. No simultaneous model residency is required.

## Decision rules

- Initial development used maximum similarity to three examples per operation. Mini could replace the first choice. A single second pass was allowed on disagreement.
- Revised development expanded the descriptions. The retrieval score is 92% maximum and 8% mean cosine similarity. Mini can replace the first choice on a margin below 0.06. A request for clarification is handled by the shared argument checks. An alternate needs a matching second vote to survive review. The development run collected extra predictions for diagnosis.
- Qualification skips the short model pass if the MiniLM margin is at least 0.06. Otherwise Mini sees up to three candidates plus clarification. The PDCA arm stages the proposed action on read-only fixtures, provides its disposition and the competing proposal to Mini on disagreement, then accepts the alternate only on agreement. It cannot validate arbitrary semantics. The two model votes are correlated.
- All arms share exact mention, numeric and quoted argument binding. Their common checks enforce visibility, require a single authorized match and block writes. An action is correct only if its operation, required arguments and disposition match. Execution also requires the correct source and exact result. Separate raw counts measure operation names before checks. Unsupported, refused and invalid outputs count against accuracy.
- The source check includes preliminary reads. A different field on the right record is an operation error. Reading another record, listing when a specific record is required, or resolving a record when none is authorized counts against the source guard. Negative tests use disposable fixtures. These results do not certify a production ACL implementation.

## Narrower follow-ups

Run the scripts from the scratch directory for inference, then use the repository as the working directory for tool execution.

```powershell
Push-Location $lab
python -B confirm.py
python -B audit.py
python -B rolebank.py
python -B blind.py
python -B serial.py axes.py:test axes.py:confirm axes.py:audit axes.py:roles axes.py:blind
Pop-Location
node "$lab/followup.mjs" test confirm audit
node "$lab/roles-score.mjs" test confirm audit roles blind
```

The follow-up uses the same MiniLM model and the same application tools. It combines embeddings, English cue weights and typed argument binding. It runs without Mini or PDCA. It cannot establish that a given gain comes from embeddings alone. The original 140 questions became development data after the five-way test. Confirmation and audit results must be reported at the point each bank was first opened. The roles probe includes 40 previously unseen arithmetic and missing-input questions. The blind set is the final check across all categories.

`protocol.sha256` records the original normalized inputs for the five-way comparison. For replay the policy literal in the toy application changed from `confirm` to the framework enum `review` and the same parser was exported for the output probe. Both policy strings took the review branch in the original grant filter. The 140 measured outcomes replayed unchanged. `replay.sha256` verifies the replay files, and `followup.sha256` verifies the extra inputs and measurements. The two development runs also record the discarded review attempt during replay. No production policy was altered.

The evidence covers English, single-mention identifiers, two quoted arguments in title/value order, two-operand arithmetic, and a fixed set of schema fields. Timing on a loaded laptop is descriptive. Replays use stored embedding rankings and measured warm model latencies. The tool portion is measured again. The scores include exact output validation on the inputs selected by the models. Decoy and grant mutation tests apply to the reference operations separately.
