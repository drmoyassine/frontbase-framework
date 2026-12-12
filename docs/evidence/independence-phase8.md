# Phase 8 · API behavior evidence

The 0.5.0 regression reference still measures 334 community operations and 389 full contracts. A single HTTP exchange leaves 229 community outcomes inconclusive, including a blocked move fixture. The [additional scenarios](../../packages/backend/test/community-effects.mjs) use fresh local applications and disposable databases. They neither change the reference classifications nor contact real providers.

## Community results

| Operations | Evidence | Examples and limits |
| ---: | --- | --- |
| 187 | Local behavior | Persisted changes, independent reads, tenant filtering, SQLite records, workflow version history, configuration, resets and negative cases. Some checks seed a record directly to isolate a read. |
| 31 | Simulated integrations | 29 operations check ordered outbound methods, origins and paths against a fake transport. Two additional requests check the resulting WordPress import record and progress events. Credentials, remote mutations, live delivery and real provider compatibility remain unverified. |
| 11 | Protocol and defaults | Health and preflight responses, schemas, credits, metrics, variable registry and GPU record existence. These checks cannot establish service availability. |

The runner records a method and contract path only after every assertion in its scenario succeeds. It requires the entire inconclusive set and verifies the split above. Three controls rerun individual scenarios with a skipped Redis write, an inflated event count and a missing vector-provider request. Each must trip its own assertion. The CI artifact `community-effects` contains operation names and scenarios only.

### Follow-up decisions

1. [GPU test](../../packages/backend/src/api/routes/edge-misc.ts) reports reachability based on record existence. Decide whether to change the wording or add a genuine provider probe before relying on it for readiness.
2. [Redis settings](../../packages/backend/src/api/routes/settings.ts) save the submitted TTL, but GET explicitly returns defaults. Decide the intended read contract before changing it. The separate sync settings round trip is tested independently.
3. [Cross-storage moves](../../packages/backend/src/api/routes/storage.ts) return a synchronous result. The original job fixture cannot produce a job ID. A seeded job proves the progress calculation only. Determine whether an asynchronous producer is required.
4. Use dedicated sandbox accounts for live provider checks. The Turso operation here verifies a local registration. The local Netlify and Vercel records do not prove discovery or creation on those services.

## Full-only results

See the [operation inventory and console findings](full-api-inventory.md) for the disposition of each unregistered operation.

The [full-edition runner](../../packages/backend/test/full-edition.mjs) computes the method and path difference between both contracts. It exercises the same tenant and billing assertions used by the mutation suites, including signed sandbox billing events. Plan tests read back limits, reject invalid updates, and verify deactivation followed by permanent deletion.

| Operations | Observed on the test backend with cloud mode enabled |
| ---: | --- |
| 16 | Successful matching handler with suite assertions across plans, tenants and billing |
| 18 | Unregistered admin routes covering add-ons, agent control, quotas and provisioning |
| 12 | Unregistered project, membership, account and datasource routes |
| 7 | Unregistered tenant self-service, invites, slug and add-on routes |
| 2 | Unregistered vector search and upsert routes |

Every unregistered operation must be absent from the router and return the router's exact 404 response to a master-admin request. A handler returning a resource-level 404 cannot pass this check. The test prints every method and path. A new registered route requires a success scenario and an explicit review of the inventory. These gaps were observed on the current backend and do not establish production availability elsewhere. Review ownership and intended scope before implementing handlers or changing the published contract.

## Replay

After a frozen install and workspace build, run from the repository root with a writable temporary report path.

```sh
node packages/backend/test/full-edition.mjs
node packages/backend/test/compat-conformance.mjs --gate --behavior --diagnostic-integrity --effects --report=probe.json
node packages/backend/test/release-050.mjs probe.json
```

The second command writes the existing report and a separate `probe.json.effects.json`. On Windows the original JSON matched the prior local report byte for byte (SHA-256 `75b757b76ebe90beae0a86f750a9eeecc0ea68c9f7c520e4a91b6d8c96ae1f33`). The 0.5.0 comparison also passed the two-tenant upgrade and all 15 migrated renders. No runtime, package, data or schema change is required to reverse this test-only phase.
