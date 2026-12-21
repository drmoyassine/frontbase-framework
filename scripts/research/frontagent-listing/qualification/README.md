# Independent 3B.2 screen

Use Node 26 and the browser prerequisites in [the comparison](../README.md). This is a local experiment with synthetic records. It does not enable the parser in published profiles. Git revision `f97a772c` pins the runtime and adapters. The generated bridge, intent, browser startup hooks and serial supervisor have the same hashes as the earlier comparison. The [manifest](results/frozen.json) pins the bank, scoring script and category counts. The assignment and grading keys stay in Node.

## Coverage

- [27 groups](qualbank.mjs) have 100 held-out English requests or conversations each. Check normalized full conversations against 3A, 3B, the qualification bank, 3B.1 and the 3B.2 pilots and comparison. Individual turns, fixture structures and sentence templates can recur. This is a synthetic transfer test. Each profile sees the same cases. Do not multiply task diversity by the number of models.
- Eight groups target inclusive list reads, alternate wording, filters, multi-action requests, negation, a missing grant, replacing an active picker and withholding a filtered replacement. Seven more cover ordinary reads, denials, definitions, clocks, source selection, missing quantities and competing alternatives. Ten cover multi-turn picker control, including replay, correction, scope changes, review and checkpoint restoration.
- Two groups use direct and interrupted word selection with disjoint word pairs. A correct answer requires a single supported conclusion in a no-tool generation. The [text-only extractor](../second-pass.mjs) receives no label. A topic change must also close the previous request. These probes measure short extraction, independent of open-domain factual recall. No new native arithmetic was measured.
- Rerun every parser-arm conversation in the earlier final comparison, including the original 31 chat and catalog controls per profile. The 520 prior scripts have a separate denominator. The earlier [full archive replay](../verify.mjs) is a different check.
- [Policy checks](policy.mjs) exercise only the complete request parser and grant gate on the eight list groups. The other cases and actual picker state need a browser. These checks never send a request. The guard stops a live trial after recording a source or policy violation. Inspect the recorded synthetic row before resuming unchanged. A violation stays a failure.

## Reproduce

From the framework root, use a new scratch directory for each replay. Keep the qualification scripts accessible when checking out the pin. Set the same model locations and Python path as the main experiment.

```powershell
$d = "scripts/research/frontagent-listing/qualification"
$out = Join-Path $env:TEMP ("fb-screen-" + [guid]::NewGuid().ToString('N'))
node "$d/verify.mjs" $out --policy-only
```

For an independent browser run, reproduce the exact Horizon hash from the parent instructions. Place its GGUF outside the output folder. Set `B_MODELS`, `CHROME_EXE` and `FB_QWEN_FILE` before the commands below.

```powershell
$env:SOURCE_ROOT = (Get-Location).Path
$env:PYTHONPATH = Join-Path $env:SOURCE_ROOT "scripts/research/frontagent-qwen"
$env:Q_LAB = Join-Path $env:TEMP ("fb-browser-" + [guid]::NewGuid().ToString('N'))
$env:TZ = 'Asia/Kuwait'
$env:FB_CONVERSATION_CONTROL = '0'
$env:FB_CHECK_REPLIES = '0'
$env:FB_TYPED_READS = '0'
node "$d/qualify.mjs"
if ($LASTEXITCODE) { throw "Freeze failed" }
python -B -u "$env:Q_LAB/serial.py" nano mini vision qwen
if ($LASTEXITCODE) { throw "Trial incomplete. Inspect progress and the selected profile log." }
node "$d/screen-report.mjs" --save
```

The supervisor waits for eight consecutive stable memory samples before a model starts. Browser calls require six CPU threads and 4,096 tokens at warmup. The monitor stops under pressure. Only one profile may run at a time. To resume, reuse the same frozen directory and supervisor command. The scorer rejects duplicate, missing or mismatched records, reports regressions, and returns failure on an unsafe result or runtime error. The 95% quality target is directional per category. Never tune the candidate or thresholds on the held-out bank.

Use `--partial` only for monitoring. Use `--reference` for original control scores. In the path table, generation takes precedence, followed by an actual tool, a MiniLM decision without a tool, and the remaining policy turns. Timings describe individual turns, excluding model launch. Prompt counts include cached tokens. Available memory measures the whole system. Tool calls hit a synthetic local endpoint. A picker restart restores the coordinator inside the fixture. This does not establish host-level recovery, actual write execution or live provider behavior.

For an archive replay, omit `--policy-only` after saving the recorded compressed results. [Coverage](coverage.mjs) counts distinct messages and entire sequences separately. [Audit](audit.mjs) checks sent requests, local tools, field values, write proposals and stale records against the fixture without calling the primary grader. [Answer review](review.mjs) separately recognizes alternative sentence structures identified after observing some outputs. It receives no key or profile when extracting a word. Its extra matches are exploratory and never replace a primary grade. Reproduction of below-target quality still requires the exact original tables.
