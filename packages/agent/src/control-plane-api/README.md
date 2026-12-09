# control-plane-api — the control plane over HTTP

The definition contract ([`../control-plane`](../control-plane/README.md), DEC-010) says what an agent *is*. This folder is how systems read and write one: the same contract, behind one store port, answering Web `Request`s. DEC-011.

It is the kernel package's `control-plane-api` subpath (`controlPlaneApi` at the package root). Like the contract, it imports nothing from outside the two folders but a type, uses no runtime API, and runs unchanged wherever the package runs — CI checks its types and imports it under plain Node.

## The three parts

| File | What it is |
|---|---|
| `router.ts` | `handleControlPlaneRequest(request, deps)`: nine routes under `/control/v1`. Knows HTTP and the contract; reaches a database only through the port. |
| `types.ts` | The port, `ControlPlaneStore`, and who is calling, `Caller`. |
| `supabase-store.ts` | The port over a Supabase client: `supabaseControlPlaneStore({ caller, client, turnStore })`. |
| `memory-store.ts` | The port answered from memory: tests, examples, a browser tier's last-good copy. |
| `skills.ts` | A grant that names a skill by slug alone takes its id from the store. |

## How a host mounts it

```ts
import { controlPlaneApi } from "@drmoyassine/agent-kernel";
import { toTurnStore } from "@drmoyassine/agent-kernel/backends/supabase/turn-store";

// 1. WHO is calling. The host settles it before the router runs: a person's
//    login verified in code, or a consumer key the database looked up by its
//    hash. The router does not authenticate.
const caller = { kind: "consumer", consumer: "frontbase", tenant: "site-a", scopes: ["read", "write"] };

// 2. The client that goes with the answer: the person's own (their login on
//    every request), or the service client for a key.
const store = controlPlaneApi.supabaseControlPlaneStore({ caller, client, turnStore: toTurnStore(client) });

// 3. The router.
return await controlPlaneApi.handleControlPlaneRequest(request, { store, corsHeaders });
```

The consumer's edge half — `supabase/functions/control-plane/` in studygram-app — is exactly these three steps; its handler takes the package's functions as arguments, so a test drives it with nothing on the network.

## The routes

| Route | Answers |
|---|---|
| `GET /control/v1/agents` | `{ agents }`: slug, name, revision, whether active, when last changed. |
| `GET /control/v1/agents/{slug}` | `{ definition }`; the revision is the `ETag` (`"r7"`) and an unchanged agent is a 304 to `If-None-Match`. `?revision=` reads a stored revision. |
| `PUT /control/v1/agents/{slug}` | `{ slug, revision, created, warnings? }`. The definition goes through `parseAgentDefinition` first; the revision it was prepared against — `If-Match`, or the one it carries — is checked by the store. |
| `POST /control/v1/agents/{slug}/rollback` | `{ revision }` in the body → that revision is written back as a new one. |
| `GET /control/v1/agents/{slug}/resolved` | `?target=kernel` (the default), `workspace`, `visitor` (`&key=`), or `prompt` → `{ bundle, report }`. |
| `POST /control/v1/agents/{slug}/render` | `{ variables, skillDescriptions? }` → `{ prompt, sections, report }`; a placeholder without a value is a 422 naming it. |
| `GET /control/v1/revisions/{slug}` | `{ revisions }`: who wrote each, and how (migration, editor, api, db). |
| `GET` / `PUT /control/v1/catalog` | `{ entries }`. A put replaces each entry of the same `(consumer, name)` and leaves the rest. |

A path may be mounted under a prefix (`/control-plane/control/v1/…`): the router looks for `/control/v1` in the path.

**These routes as an OpenAPI 3.1 document:** [`../control-plane/schema/control-plane.openapi.json`](../control-plane/schema/control-plane.openapi.json), for a client's tooling and for anyone who cannot run the router. Every example in it is an answer this router really gave — `scripts/contract-checks/live.ts` sends the fixture definition through the router and the in-memory store, and `deno task sync` (from that folder) writes what came back — and a test holds the document to the router: its routes and methods, and every schema against the real answers. After a change to what the router answers, run the sync and read the document's diff.

## Five rules, on every route

1. **The router never throws.** A fault inside it is a 500 that says nothing about itself.
2. **A refusal says why and what to do next**, in `error.message`, under a stable `error.code`: `not_found`, `not_permitted`, `revision_conflict`, `invalid`, `variables_missing`, `bad_request`, `too_large`, `method_not_allowed`, `store_unavailable`, `internal`.
3. **Nothing is written that did not validate.** A definition is parsed first; every problem comes back with its path in `error.issues`.
4. **A stale revision is a 409, and nothing is written.** The caller states the revision it read.
5. **The router does not authenticate.** `Caller` is the host's answer.

## The port

`ControlPlaneStore` has eight methods; every one resolves and none throws:

| Method | Answers |
|---|---|
| `listAgents()` | The listings the caller may see. |
| `getAgent(slug, revision?)` | `{ snapshot, revision }`: the rows as the revision trigger stores them. |
| `listRevisions(slug)` | The history. |
| `saveAgent(slug, definition, { revision })` | `{ revision, created }`. **It takes the definition**, not rows: a grant may name a skill by slug alone, and only the store knows which id that is. |
| `getCatalog(consumer?)`, `putCatalog(entries)` | The catalog. |
| `resolve(slug)` | The rows the kernel's own `TurnStore` reads return — what `resolved?target=kernel` compiles from — or null when the agent is not there. |

A refusal is `{ ok: false, status, error }` with a status of 403, 404, 409, 422 or 503 and a sentence a caller can act on.

## The Supabase store: two doors

The migration behind it (agent-runtime `0021`) gives every function a name that says which door it is:

| | without `_as` | with `_as` |
|---|---|---|
| in the database | runs as the caller | `SECURITY DEFINER` |
| who may call | a signed-in person | the service role only |
| what confines it | row-level security, on every statement | the key's `(consumer, tenant)`, written into every statement |
| the store passes | the person's client | the service client, and the key's consumer and tenant |

So the store decides nothing about a person's rights: a login without `settings.agent_config` reads no agent, and its save is refused by the table's policy — which the store reports as a 403 that names the capability. A consumer key is confined before the database is asked: without the `write` scope, or for a definition from outside its `(consumer, tenant)`, the store refuses and makes no call.

`resolve` uses the kernel's own reads (`selectProfileRow`, `selectGlobalSkills`, `selectProfileSkills`, `selectProfileSubagents`, `selectProfileExternalTools`) so a resolved bundle is what a live turn is resolved from, and adds what those reads leave out from the snapshot: each tool's approval mode, the audiences and the bindings. **The order is the kernel's.** The kernel target of `resolved` takes an agent's tools and skills in the order those reads return them (`definitionInStoreOrder`): a stored snapshot orders its tools by name, and a compile from the snapshot alone offered the same tools in a different order from the turn that runs on the tables — found on the consumer's live rows, where every agent was affected.

The client is a shape of two methods — `rpc(name, args)` and `from("agent_skills").select("id, slug")` — so the store never imports supabase-js. A real `SupabaseClient` fits it (a test asserts that at the type level).

## What a refusal becomes

| The database says | The caller gets |
|---|---|
| `revision_conflict: …` | 409, with the function's own sentence. |
| `not_found: …` (an agent outside a key's scope) | 404. |
| a unique violation on create | 409: an agent with that slug exists. |
| `42501`, or a row-level-security refusal | 403: this login holds no `settings.agent_config`. |
| a check, a foreign key, an invalid argument, `CHANNEL CONFLICT` | 422, "nothing was written", with the database's sentence. |
| anything else — a gateway fault, a timeout, a network error | 503, and nothing of the fault. |

On a **write**, a refusal the database explains is the caller's to read. On a **read** there is nothing to have conflicted with, so those are faults.

## Limits, stated

- A listing answers at most 500 agents; a body may carry at most 1 MB; a catalog put at most 2,000 entries. None is paginated.
- A stored snapshot that does not parse as one is a 422 naming the path: the agent can be neither read nor written until its rows are repaired.
- The channel-conflict guard and the resolver are per consumer, not per tenant.
- Keys are rows an administrator issues; there is no key-management route here.

## How it is proven

- `router_test.ts` (18) against the memory store: every route, every refusal, the five rules above, and that the kernel target follows the kernel's order.
- `supabase-store_test.ts` (15) against a client that answers as `0021` does: which door each call takes, what each refusal becomes, that a fault carries nothing, and that what `resolve` assembles compiles to the kernel's own hydration of the same reads.
- The database side: the apply drill, the conformance drill and an access suite that runs as the real roles — see DEC-011.
- The consumer's live rows, read-only: for each of its seven agents on every channel it serves, the bundle the API resolves is what the kernel's hydration builds from the same reads.
