// The acceptance checks for a build that takes the engine as it is (DEC-013).
//
// The frontbase agent adopts the kernel's contract, its control-plane API and
// its engine, and publishes them as a package of its own. This script takes
// such a package, as it was built, and runs the checks that say it is the same
// engine: it reads a setting the way the engine does, the contract compiles
// the fixture definition as the contract does, the router answers as the
// router does, and the six golden prompts render byte for byte.
//
//   node core/acceptance/run.mjs [package directory] [mapping file]
//
// The package directory is one that holds the built package (a package.json
// with its name and an `exports` map). The default is the kernel's own build,
// `core/npm`. The five entry points are resolved through that package's own
// `exports`, by the kernel's subpath names:
//
//   agentProfile    agent-profile               consumerConfig  kernel/consumer-config
//   kernelEnv       kernel/env                  controlPlane    control-plane
//   controlPlaneApi control-plane-api
//
// A package that names them differently takes a mapping file (JSON) with any
// of those five keys and its own subpath as the value.
//
// Needs Node 22.18 or later (the resolver beside this script is TypeScript).
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULTS = {
  agentProfile: "agent-profile",
  consumerConfig: "kernel/consumer-config",
  kernelEnv: "kernel/env",
  controlPlane: "control-plane",
  controlPlaneApi: "control-plane-api",
};
/** Settings the engine reads; scrubbed first, so the limits it reads at load are the documented defaults. */
const SETTINGS = [
  "KERNEL_MAX_OUTPUT_TOKENS",
  "SUBAGENT_MAX_STEPS",
  "SUBAGENT_DEADLINE_MS",
  "MAX_TURN_MS",
  "AGENT_TEXT_MODEL_API_KEY",
  "LOVABLE_API_KEY",
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "AGENT_CONTACT_ID",
];
const here = (...parts) =>
  fileURLToPath(new URL(join(...parts), import.meta.url));

let failed = 0;
let passed = 0;
/** One check: a name, and what came back when it did not hold. */
function check(name, ok, detail = "") {
  if (ok) passed++;
  else {
    failed++;
    console.log(
      `FAIL  ${name}${
        detail
          ? `\n      ${
            String(detail).split("\n").join("\n      ").slice(0, 900)
          }`
          : ""
      }`,
    );
  }
}

// ── the package ─────────────────────────────────────────────────────────────
const packageDir = resolve(process.argv[2] ?? here("..", "npm"));
const mapping = process.argv[3]
  ? JSON.parse(readFileSync(process.argv[3], "utf8"))
  : {};
const subpaths = { ...DEFAULTS, ...mapping };
let pkg;
try {
  pkg = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
} catch (error) {
  console.log(
    `FAIL  the package directory (${packageDir}) holds no package.json: ${error.message}`,
  );
  process.exit(1);
}
/**
 * Import one entry point of the package: its ES module, found through the
 * package's own `exports` (the `import` condition, else the first string
 * there). The ES module and not the CommonJS twin, because the twin is a
 * second build: a check that passes on one says nothing about the other.
 */
function load(name) {
  const sub = subpaths[name];
  const exported = pkg.exports?.[`./${sub}`];
  if (exported === undefined) {
    throw new Error(
      `the package does not export "./${sub}" (its exports: ${
        Object.keys(pkg.exports ?? {}).join(", ")
      }). Pass a mapping file if it names the entry point otherwise.`,
    );
  }
  const condition = typeof exported === "string"
    ? exported
    : exported.import ?? exported.default ?? exported.node;
  const entry = Array.isArray(condition) ? condition[0] : condition;
  if (typeof entry !== "string") {
    throw new Error(
      `"./${sub}" is exported in a form this script cannot read: ${
        JSON.stringify(exported)
      }`,
    );
  }
  return import(pathToFileURL(join(packageDir, entry)).href);
}

console.log(`acceptance: ${pkg.name}@${pkg.version} in ${packageDir}`);

// ── 1. settings ─────────────────────────────────────────────────────────────
for (const name of SETTINGS) delete process.env[name];
const NAME = "ACCEPTANCE_SETTING";
delete process.env[NAME];
try {
  const env = await load("kernelEnv");
  const engine = await load("agentProfile");
  check(
    "the limits read when the engine loads are the documented defaults",
    engine.MAIN_TURN_DEADLINE_MS === 140_000 &&
      engine.DEFAULT_SUBAGENT_MAX_STEPS === 15 &&
      engine.DEFAULT_SUBAGENT_DEADLINE_MS === 30_000,
    `${engine.MAIN_TURN_DEADLINE_MS}, ${engine.DEFAULT_SUBAGENT_MAX_STEPS}, ${engine.DEFAULT_SUBAGENT_DEADLINE_MS}`,
  );
  check(
    "a setting read when it is used has its default where the host sets nothing",
    engine.resolveMaxOutputTokens(null) === 8192,
  );
  check(
    "the host's own environment is read, and written",
    env.envGet(NAME) === undefined &&
      (env.envSet(NAME, "kept"),
        env.envGet(NAME) === "kept" && process.env[NAME] === "kept"),
  );
  delete process.env[NAME];
  const values = new Map();
  env.configureEnv({
    get: (name) => values.get(name),
    set: (name, value) => values.set(name, value),
  });
  process.env[NAME] = "the environment's value";
  check(
    "a store handed over is the one place the engine reads and keeps settings",
    env.envGet(NAME) === undefined &&
      (env.envSet(NAME, "the store's value"),
        values.get(NAME) === "the store's value" &&
        process.env[NAME] === "the environment's value"),
  );
  env.configureEnv(null);
  check(
    "configureEnv(null) returns the engine to the host's environment",
    env.envGet(NAME) === "the environment's value",
  );
  delete process.env[NAME];
  check(
    "…and reads nothing where the host set nothing",
    env.envGet(NAME) === undefined,
  );
} catch (error) {
  check("the engine's settings load", false, error.message);
}

// ── 2. the contract ─────────────────────────────────────────────────────────
const fixture = JSON.parse(
  readFileSync(
    here(
      "..",
      "control-plane",
      "schema",
      "examples",
      "agent-with-bindings.json",
    ),
    "utf8",
  ),
);
try {
  const cp = await load("controlPlane");
  const parsed = cp.parseAgentDefinition(fixture);
  check(
    "the fixture definition is taken by the validator, with no warning",
    parsed.ok === true && parsed.warnings.length === 0,
    JSON.stringify(parsed.ok ? parsed.warnings : parsed.issues),
  );
  const definition = parsed.ok
    ? parsed.value
    : cp.emptyDefinition({ slug: "x", name: "X" });
  const resolution = {
    turn: { channel: "app_chat" },
    fallbackPersona: "x",
    accounts: {},
    skills: { global: [], attached: [] },
    subagents: [],
    externalTools: [],
  };
  const kernel = cp.compileKernel(definition, resolution);
  const verdictOf = (report, field) =>
    report.fields.find((f) => f.field === field)?.verdict;
  // A definition that grants nothing this deployment lacks: the report's fixed shape.
  const bare = cp.emptyDefinition({ slug: "ci", name: "CI" });
  bare.spec.identity.persona = "You help.";
  const bareReport = cp.compileKernel(bare, resolution).report;
  check(
    "the kernel report is true of the bundle: with nothing granted that the deployment lacks, 24 fields honoured, 7 approximated, 2 ignored",
    bareReport.fields.length === 33 &&
      JSON.stringify(bareReport.counts) ===
        JSON.stringify({ honoured: 24, approximated: 7, ignored: 2 }),
    JSON.stringify(bareReport.counts),
  );
  // The fixture names a skill and an external tool this deployment does not hold, and asks for text tool calling on a runtime that has native calling only: the report says so for each.
  check(
    "…and it says what the deployment lacks and what the runtime substitutes: three fields more approximated, each with its reason",
    kernel.report.fields.length === 33 &&
      verdictOf(kernel.report, "skills.enabled") === "approximated" &&
      verdictOf(kernel.report, "externalTools") === "approximated" &&
      verdictOf(kernel.report, "loop.toolCalling") === "approximated" &&
      kernel.report.fields.every((f) =>
        typeof f.reason === "string" && f.reason.length > 0
      ),
    JSON.stringify(kernel.report.counts),
  );
  check(
    "the kernel bundle is the definition as the engine reads it: the context text, the enabled tools in order, the loop settings as written",
    kernel.bundle.static_context === definition.spec.identity.businessContext &&
      JSON.stringify(kernel.bundle.tools.map((t) => t.tool_name)) ===
        JSON.stringify(["search_projects", "book_consultation"]) &&
      JSON.stringify(kernel.bundle.loop_config) ===
        JSON.stringify({
          toolCalling: "text",
          maxToolSteps: 8,
          turnBudgetMs: 60000,
        }),
  );
  const visitor = cp.compileVisitor(definition);
  const binding = definition.spec.bindings.find((b) =>
    b.kind === "frontbase.visitor"
  );
  check(
    "a visitor embed compiles to its binding's public persona, and to nothing private",
    visitor.bundle.instructions === binding.config.instructions &&
      visitor.bundle.runtime === "browser" &&
      !visitor.bundle.instructions.includes(definition.spec.identity.persona),
  );
  const workspace = cp.compileWorkspace(definition);
  check(
    "the workspace surface takes the enabled tools and the skill's slug",
    JSON.stringify(workspace.bundle.tools) ===
        JSON.stringify(["search_projects", "book_consultation"]) &&
      JSON.stringify(workspace.bundle.skills) ===
        JSON.stringify(["consultation-playbook"]),
  );
  check(
    "the prompt surface starts with the persona",
    cp.compilePrompt(definition).bundle.prompt.startsWith(
      definition.spec.identity.persona,
    ),
  );
  check(
    "a definition that carries a secret is refused",
    cp.parseAgentDefinition({
      ...definition,
      metadata: { ...definition.metadata, annotations: { "x-api-key": "x" } },
    }).ok === false,
  );
  check(
    "a grant without `enabled` is refused, never read as disabled",
    cp.parseAgentDefinition({
      ...definition,
      spec: { ...definition.spec, tools: [{ ref: "search_projects" }] },
    }).ok === false,
  );
  check(
    "the validator answers anything without throwing",
    cp.parseAgentDefinition({ spec: "nonsense" }).ok === false,
  );
} catch (error) {
  check("the contract loads", false, error.message);
}

// ── 3. the router ───────────────────────────────────────────────────────────
try {
  const api = await load("controlPlaneApi");
  const memory = api.createMemoryStore(
    { kind: "user", userId: "acceptance" },
    [],
  );
  memory.skills.set(
    "consultation-playbook",
    "11111111-1111-4111-8111-111111111111",
  );
  const call = async (method, path, body, headers = {}) => {
    const response = await api.handleControlPlaneRequest(
      new Request("https://acceptance.test/control/v1" + path, {
        method,
        headers: {
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      { store: memory.store },
    );
    return {
      status: response.status,
      headers: response.headers,
      body: response.status === 204 || response.status === 304
        ? null
        : await response.json(),
    };
  };
  const saved = await call("PUT", "/agents/site-assistant", fixture);
  check(
    "a save answers the revision and that the agent was created",
    saved.status === 200 && saved.body.revision === 1 &&
      saved.body.created === true && saved.headers.get("etag") === '"r1"',
    JSON.stringify(saved.body),
  );
  const read = await call("GET", "/agents/site-assistant");
  check(
    "a read answers the definition under the revision's ETag",
    read.status === 200 && read.headers.get("etag") === '"r1"' &&
      read.body.definition.spec.identity.persona ===
        fixture.spec.identity.persona,
  );
  check(
    "the agent read back validates as a definition",
    read.status === 200 &&
      (await load("controlPlane")).parseAgentDefinition(read.body.definition)
          .ok === true,
  );
  const resolved = await call(
    "GET",
    "/agents/site-assistant/resolved?target=visitor",
  );
  check(
    "resolved compiles for a runtime surface and reports on every field",
    resolved.status === 200 && resolved.body.report.fields.length === 33 &&
      resolved.body.bundle.runtime === "browser",
  );
  const stale = await call("PUT", "/agents/site-assistant", {
    ...fixture,
    metadata: { ...fixture.metadata, revision: 9 },
  });
  check(
    "a save against a revision the agent moved past is refused with 409",
    stale.status === 409 && stale.body.error.code === "revision_conflict",
    JSON.stringify(stale.body),
  );
  const changed = structuredClone(fixture);
  changed.spec.identity.objectives = "Changed.";
  check(
    "a second save moves the agent to revision 2",
    (await call("PUT", "/agents/site-assistant", changed, {
      "if-match": '"r1"',
    })).body.revision === 2,
  );
  const rolled = await call("POST", "/agents/site-assistant/rollback", {
    revision: 1,
  });
  check(
    "a rollback writes the earlier revision back as a new one",
    rolled.status === 200 && rolled.body.revision === 3 &&
      rolled.body.restoredFrom === 1,
  );
  const rendered = await call("POST", "/agents/site-assistant/render", {});
  check(
    "render answers the prompt text and the report",
    rendered.status === 200 &&
      rendered.body.prompt.startsWith(fixture.spec.identity.persona) &&
      rendered.body.sections.length === 4,
  );
  const catalog = await call("PUT", "/catalog", {
    entries: [{
      consumer: "frontbase",
      name: "search_projects",
      label: null,
      description: null,
      action: "read",
      scopes: ["all"],
      alwaysOn: false,
      meta: {},
    }],
  });
  check(
    "a consumer mirrors its tools into the catalog",
    catalog.status === 200 && catalog.body.count === 1 &&
      (await call("GET", "/catalog?consumer=frontbase")).body.entries.length ===
        1,
  );
  const invalid = structuredClone(fixture);
  delete invalid.spec.tools[0].enabled;
  const refused = await call("PUT", "/agents/site-assistant", invalid);
  check(
    "a definition with a problem is refused with the path of each, and nothing is written",
    refused.status === 422 && refused.body.error.code === "invalid" &&
      refused.body.error.issues[0].path === "spec.tools[0].enabled" &&
      (await call("GET", "/agents/site-assistant")).body.definition.metadata
          .revision === 3,
  );
  check(
    "an unknown route is 404, a wrong method 405",
    (await call("GET", "/nowhere")).status === 404 &&
      (await call("DELETE", "/agents/site-assistant")).status === 405,
  );
} catch (error) {
  check("the router loads", false, error.message);
}

// ── 4. the golden prompts ───────────────────────────────────────────────────
try {
  const { goldenConfig, goldenInputs, goldenUrl } = await import("./inputs.ts");
  const config = await load("consumerConfig");
  const engine = await load("agentProfile");
  config.configureBranding(goldenConfig.branding);
  config.configureFieldLabels(goldenConfig.fieldLabels);
  config.configureBuiltinTools({}, goldenConfig.alwaysOn);
  for (const one of goldenInputs(engine.getFallbackProfile).cases) {
    const expected = readFileSync(goldenUrl(one.name), "utf8");
    const rendered = await engine.resolveSystemPrompt(one.profile, one.ctx);
    check(
      `the golden prompt "${one.name}" renders byte for byte`,
      rendered === expected,
      firstDifference(rendered, expected),
    );
  }
} catch (error) {
  check("the golden prompts render", false, error.message);
}

/** Where two texts stop being the same, with a little of each. */
function firstDifference(rendered, expected) {
  let at = 0;
  while (
    at < rendered.length && at < expected.length &&
    rendered[at] === expected[at]
  ) at++;
  return `they differ at character ${at}: rendered ${
    JSON.stringify(rendered.slice(Math.max(0, at - 30), at + 60))
  }, golden ${JSON.stringify(expected.slice(Math.max(0, at - 30), at + 60))}`;
}

console.log(
  `\nACCEPTANCE: ${passed} checks passed, ${failed} failed — ${pkg.name}@${pkg.version}`,
);
process.exit(failed === 0 ? 0 : 1);
