# Browser portability and workflow editor repairs

The production Cloud shell runs without cross-origin isolation. A WebKit session reproduced a storage failure before the first reply. After adding Cache Storage, the compatibility loader attempted a third-party download. The standard compatibility binary expects the original load request, while the optimized Frontbase bridge uses a custom protocol. Pair each binary with its own runtime and keep the compatibility path out of the shared-slot optimization. Never escalate a failed request to hosted inference.

The fallback cache stores public model files and their metadata. MiniLM bytes are checked against the pinned size and SHA-256 on download and reuse. Storage, quota and memory failures have specific recovery text. Output limits keep the partial response visibly incomplete, without automatic replay. The user can edit the request. Authorization still precedes displaying Cloud output.

## Distribution cost

The pinned upstream 4.0.0 compatibility binary adds 17,641,894 bytes (4,814,041 bytes compressed with gzip level 9). An online model session requests its selected WASM. An offline distribution carries both. The distribution check requires the exact two binaries in all three asset trees and in the SDK archive. The three shipping archive baselines below use measured npm dry-run sizes on the first local patch build. The 3% growth rule and all eight unrelated budgets remain unchanged.

| Archive | Packed | Unpacked |
| --- | ---: | ---: |
| frontbase | 34,063,550 | 133,396,135 |
| agent | 12,727,972 | 47,350,795 |
| console | 21,991,482 | 74,445,447 |

## Validation

Run `node packages/console/wllama/verify.mjs --dist` after the console and SDK builds. After a Cloud build run `node scripts/qualify-cloud-workspace.mjs <pinned-media-directory> webkit` and repeat with `chromium`. These use a disposable local tenant, a non-isolated browser and the local Nano and MiniLM assets. A second page load denies fresh model downloads. A physical iPad remains a separate check.

The workflow editor now renders the existing CRM and confirmation actions with their schema names and icons. Compact saved nodes can omit inputs or outputs. Selecting either must not throw or populate the draft with synthetic settings. The CRM receipt still gates confirmation. The local form-protection suite and 57 focused console tests passed. These tests do not verify live delivery or write to a CRM.
