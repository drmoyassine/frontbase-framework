# control-plane — the agent control plane's contract

One definition every system reads an agent through. An agent is edited once, and each runtime compiles that definition into what it can actually run — and says what it could not.

This folder is the contract. It **imports nothing from the kernel, uses no Deno or Node feature, and has no dependency**. It runs unchanged wherever the package runs, and another repository can copy it as it is.

## Use it

```ts
import { controlPlane } from "@drmoyassine/agent-kernel";
// or deep-import: import { … } from "@drmoyassine/agent-kernel/control-plane";

// 1. Untrusted JSON → a definition. Every problem is reported at once, with its path.
const parsed = controlPlane.parseAgentDefinition(input);
if (!parsed.ok) throw new Error(parsed.issues.map((i) => `${i.path}: ${i.message}`).join("; "));
const definition = parsed.value;

// 2. The definition as the turn engine receives it — the same profile the
//    kernel's own hydration builds from the rows.
const kernel = controlPlane.compileKernel(definition, resolution);

// 3. …as a reduced runtime receives it.
const workspace = controlPlane.compileWorkspace(definition); // frontbase's workspace agent
const visitor = controlPlane.compileVisitor(definition);     // a published visitor embed
const prompt = controlPlane.compilePrompt(definition, { variables }); // a text-only consumer

kernel.report.counts; // { honoured: 24, approximated: 7, ignored: 2 }
```

## Three layers, kept apart

| Layer | Type | Holds |
|---|---|---|
| Definition | `AgentDefinition` | What the agent is: identity, prompt, model, tool grants, skills, sub-agents, external tools, audiences, bindings. References other things by name, slug or id. |
| Resolution | `KernelResolution` | What the references point at in one deployment: model accounts, skills, callable profiles, external tools — and the turn. |
| Bundle | `KernelAgentProfile`, `WorkspaceBundle`, `VisitorBundle`, `PromptBundle` | What one runtime receives. |

A definition is held to five rules:

- **It is JSON.** Every value is a string, a finite number, a boolean, null, a plain object or an array; nothing is nested more than 64 levels; no string holds a NUL or half of a surrogate pair; no key is `__proto__`; an array holds its items and nothing else; no property is a getter. Each is refused by its path. What passes can be stored and serialised.
- **It never holds a secret.** A key that names one, with a value, anywhere in the document, is refused. That is a secret's name in any casing or separator (`apiKey`, `x-api-key`, `password`, `authorization`, `bearer`, `priv_key`, `mnemonic`), a compound (`accessTokenValue`, `token_value`, `api_hash`), a `…_KEY` in environment-variable style (`OPENAI_KEY`, `SUPABASE_SERVICE_ROLE_KEY`), and `token` in a credential's company (`api_token`, `csrf_token`). Name the secret instead, as the kernel's own rows do (`apiKeySecretName`): a key ending in `name`, `ref`, `id` or `env` is a pointer. A key that is *about* a secret is not one (`tokenExpiry`, `authorizationUrl`), and neither is a count of tokens (`maxOutputTokens`). The rule reads the key's name. It is not complete — a secret under an innocent key (`note`, `cookie`) is not caught — and it is over-inclusive on purpose: a status flag about secrets (`has_credentials`) has to be named without the word.
- **Every grant says whether it is enabled.** `enabled` is required on each tool, skill, sub-agent, external-tool and binding row. An omitted flag is an error; it is never read as "disabled".
- **Nothing is duplicated where the stores keep it unique, and an agent is not its own sub-agent.** Both are constraints on the agent tables.
- **Loop settings are the agent's to tighten.** `loop` carries three settings — `toolCalling`, `maxToolSteps` and `turnBudgetMs` — in the shape of the agent table's column: an absent key is the runtime's default. An agent can only tighten. The kernel runtime cuts a step cap above 50 and a turn budget above its deployment's own, and the compile says when it did. That runtime has native tool calling only: an agent that asks for the text protocol gets native calling, and the report says so. frontbase's browser loop reads no loop setting yet; how it should is an open question for the frontbase team.

## Every compile returns a report

`report.fields` has one entry per definition field — and the list of fields is fixed, so every report accounts for the same thirty-three fields:

```ts
{ field: "tools[].approvalMode", verdict: "ignored", reason: "The browser loop has no approval step; a tool runs when the model calls it." }
```

| Surface | Honours | Leaves out |
|---|---|---|
| `kernel` — the turn engine | 24 of the 33 fields | generation parameters (the engine takes them from the model account); bindings (the engine does not read them) |
| `browser.workspace` — frontbase's workspace agent | the identity (flattened into one prompt, capped at 4000 characters), enabled tools (names, at most 80), enabled skills (ids, at most 30), bindings | context blocks, scopes, approval modes, gates, sub-agents, external tools, the model, limits, behaviour |
| `browser.visitor` — a published visitor embed | bindings | everything else: the embed reads only its binding's public instructions |
| `prompt` — a text-only consumer | the identity, as text | everything else |

Of the 24 the kernel honours, nineteen are read from the bundle as written: sixteen, and the three loop settings. Five are applied before it — the bundle holds what the grants and gates admit for this turn, and nothing is left for the engine to decide: which tools are enabled, which skills are enabled and under what gate, and which sub-agents and external tools are attached. Each reason says which of the two it is.

**Seven more fields a kernel deployment honours, but not through the bundle.** Routing reads the agent's channels, audiences and sort order from the agent tables; the approval gate reads a tool's approval mode from them; and an agent that lists this one as a sub-agent reads whether it may be called, and under what label and description. None of that is read from the profile a turn runs on, so the kernel report marks these seven `approximated` and says why. A bundle handed over on its own does not carry them.

Five rules the report depends on:

- **A visitor is anonymous.** Its instructions come only from the `frontbase.visitor` binding. They are never derived from the private identity, and a binding without instructions compiles to an empty string, with a note.
- **A cap is reported.** When text is cut to fit a surface, the field is marked `approximated` and the reason says how much was cut. A cut never splits a character, and what comes out is never past the cap.
- **Nothing leaves in silence.** A registry tool the engine cannot use, an attached agent that is not exposed as a tool, a grant that nothing in the deployment holds, a model account the deployment lacks, an empty persona, a skill grant the rows cannot be matched to: each is counted and reported on its own field, with what to do about it.
- **The rules are data.** They live in `fields.ts`, one table per surface, complete by type: a surface that forgets a field does not compile.
- **A report describes its bundle.** It says what that runtime received, not what a deployment does.

## Documents for tools, and for those who cannot run the contract

`schema/` holds three documents (DEC-013). They are data — JSON only — and travel with the folder.

| File | What it is |
|---|---|
| `schema/agent-definition.schema.json` | The definition's shape as a JSON Schema (2020-12), with the catalog entry, the compile report and the validation issue defined beside it. |
| `schema/control-plane.openapi.json` | The nine routes of the control-plane API as an OpenAPI 3.1 document, which references that schema. |
| `schema/examples/agent-with-bindings.json` | One complete definition carrying all three binding kinds this version knows. The definition to start from. |

**The validator is the authority; the schema accepts everything it accepts.** The schema states what a schema can: the fields, their types, the enumerations, what is required, a gate's three dimensions, and that a visitor binding declares where its embed runs. It does not state what only the validator can see: a key that names a secret, nesting past 64 levels, a tool, a skill, a sub-agent, an external tool, an audience or a binding that appears twice, and an agent that is its own sub-agent. The schema's own description says so. A definition that conforms may still be refused.

The documents are held to the code, in `scripts/contract-checks/` (its own folder, its own dependencies):

- everything the validator accepts conforms to the schema — the fixture, every field of it left out one at a time, and four thousand varied definitions — and sixty-two problems a schema can state are refused by both;
- every reference in the API document resolves, and nothing in it is defined and then never used;
- the routes and methods the document lists are the ones the router answers, and no others;
- every example conforms to the schema where it is shown — and **every example is an answer the router really gives**: `live.ts` runs the fixture through the router and the in-memory store, and `deno task sync` writes what came back into the document. No example was written by hand;
- the API document is also read by an independent validator (`redocly.yaml`), which has caught what the checks above could not.

```sh
cd scripts/contract-checks
deno task test     # the documents against the validator and the router
deno task sync     # after a change to what the router answers: write its real answers into the document
```

## The validator's contract

- Every problem is reported at once, with its path, and the validator **never throws**. That holds for what the wire can carry and for what only code can build: a body nested 20,000 levels deep, a getter, a proxy, a sparse array, an array carrying its own `toJSON`. Any of those is a refusal like another.
- The value it returns matches its type at runtime — an omitted field with a default is filled in — and shares no object with the input.
- Its enumeration and shape rules are the agent tables' own CHECK constraints: a tool's scope and approval mode, an audience's kind, a gate's shape, daily limits above zero, no self sub-agent. Where the tables have no CHECK, it refuses nothing a stored row can hold — text of any length, a budget at or below zero, an empty string in a channel list, a context config the kernel runs — and warns where a runtime will not use the value as written. Three things a stored row could hold are still refused: an empty slug or name, a binding config that is not an object, and a channel list with a null in it.

## Adapters

| Module | From | To |
|---|---|---|
| `row-snapshot` | the JSON each agent revision stores (`agent_revisions.snapshot`) | a definition, and back |
| `store-rows` | the rows the kernel's `TurnStore` returns | a definition and a resolution, and back |
| `kernel-profile` | a profile the kernel has already hydrated | a definition and a resolution, and back |
| `frontbase` | a workspace draft, a visitor profile, the legacy settings blob | a definition, and back |

What each one does exactly:

- **`row-snapshot`** returns a snapshot equal as a JSON value to the one it was given. Three things come back normalised: the SQLite twin's `1`/`0` come back as `true`/`false`; the keys of `profile` come back in the module's order; a profile that lacked a modelled column comes back with it. A value the parser cannot carry unchanged is refused by its path, never rewritten. A column that is `NOT NULL` takes its default when absent and refuses a null.
- **`store-rows`**: the kernel's skill read returns a skill by slug and no id, so a definition built from store rows alone names its skills by slug. Such a definition cannot be written as junction rows until the slug is resolved to an id (`rowSnapshotFromDefinition` says so rather than writing an empty id); `storeRowsFromDefinition` hands it to a store by slug instead, attached and enabled. A grant by id alone is reported by `compileKernel` when the rows carry no ids to check it against; a host that adds `skill_id` to each row closes the gap. `definitionInStoreOrder` gives a stored definition the tools and skills of such rows, in their order: the kernel reads an agent's tools itself, in the table's order, while a stored snapshot orders them by name — a compile from the snapshot alone would offer the same tools in a different order from the turn that runs on the tables.
- **`kernel-profile`**: a hand-built profile comes back from its definition exactly, key for key. A sub-agent reference that omitted `descriptionOverride` comes back with it as `null`, because the kernel's type requires the key.
- **`frontbase`**: a visitor entry comes back with every key and value it went in with, including keys this contract has never heard of and a slug that is not URL-safe. Two keys are set where the entry had none: the slug and `visitor_runtime` (`"browser"`, which is what frontbase's own save writes). A definition published in more than one place has to name the binding to write (`frontbaseVisitorFromDefinition(def, key)`). A parsed entry is the caller's own copy. The workspace draft a definition compiles to comes trimmed, as frontbase's own save leaves it.

A hydrated profile carries neither audiences nor bindings nor a tool's approval mode: a definition built from one has none of them. Start from the rows or a stored revision when those matter.

## What is pinned by tests

- `compileKernel` equals the kernel's own `resolveAgentProfile` over the same rows: five turns of a full agent, and one of a minimal one.
- The bundle's type is the kernel's `AgentProfile`, asserted at the type level.
- The report is 24 honoured, 7 read from the agent tables, 2 ignored. A test reads the kernel's turn-time sources and checks that each field marked honoured is either read off a `profile` by the engine or applied into a container it reads, and that none of the seven is read off a `profile`.
- Nothing leaves in silence: each unreported drop that a review found has a test.
- Loop settings come back key for key from a stored revision, ride in the bundle as the column's own shape, and are reported when the runtime cut them. In the kernel's own tests, a real turn ends at the agent's step cap.
- The context gate decides exactly as the kernel's gate decides.
- A stored revision snapshot goes rows → definition → rows equal; a definition the validator accepted goes back to the same value; a skill by slug alone is never written as an empty id.
- A definition never holds a secret, under the spellings three adversarial reviews tried. A list of key names that are not secrets — counts, cursors, pointers, keys about a token — is kept in the test and is not flagged.
- The validator answers without throwing: the deep body, the getter, the proxy, the sparse array, the array with its own `toJSON`. It refuses `__proto__`, NUL and a broken character, and shares nothing with its input.
- A `{{placeholder}}` never reaches a prompt unfilled; a cut never splits a character and never passes the cap (every persona length from 3980 to 4005, with nought to three sections after it).
- frontbase's workspace draft and visitor profile map in and back, for every key they hold.
- The sources use no runtime API and import nothing outside the folder.
- The fixture definition is one the validator takes as it is, in the form a saved definition is read back in, and its visitor binding compiles to its public persona and to nothing private (`fixture_test.ts`).

The tests are Deno tests (`*_test.ts`, plus `testing/`); they are not part of the contract. The documents' checks live outside the folder, in `scripts/contract-checks/`.

## Using the folder elsewhere

- **Node 23.6+** loads the sources as they are (type stripping); verified on Node 26.
- **The published package** carries the folder as the `control-plane` subpath, ESM and CommonJS, and passes the package's strict TypeScript gate. It passes again with `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess` on, and a consumer in a project with `exactOptionalPropertyTypes` on can pass `undefined` wherever a parameter or a field of the definition is optional.
- **A direct copy:** the sources import each other with explicit `.ts` extensions. A bundler such as Vite resolves those as they are. A `tsc` project needs either `allowImportingTsExtensions` or `rewriteRelativeImportExtensions` (TypeScript 5.7+). A bundler build was not exercised here.
- The entry point is `index.ts`: it exports the contract's public names, types included.

## Not in this version

- The JSON Schema states the shape and not the whole contract: see "Documents for tools" above. It describes a definition as the validator accepts one, so it is silent on fields a client may leave out and a saved definition carries.
- The API document declares what the router answers. A 401 is the host's and is described, not declared; the document's `info.version` is the package's and changes with it.
- Bindings are validated for the three `frontbase.*` kinds; any other kind passes with an unvalidated config.
- The caps in the browser compilers are frontbase's today (100 / 4000 / 80 / 30 / 2000, and 180 for a tool name) and must be changed when frontbase changes them.
- On the prompt tier an unterminated `{{` is text. A terminated `{{…}}` is always a placeholder; a literal one can only be passed by supplying a value for that exact text.
- The secret rule is by key name and cannot be complete. It does not try to catch `cookie` or a connection string.
- The kernel runtime has native tool calling only. `loop.toolCalling: "text"` is carried as asked and reported `approximated`; the engine used native calling.
- frontbase's browser loop reads no loop setting. Its caps are constants in its code, and its defaults are the frontbase team's to determine.
