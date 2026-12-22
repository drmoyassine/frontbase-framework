/**
 * control-plane/validate — is this a well-formed agent definition?
 *
 * Structural and semantic checks on untrusted input, collected rather than
 * fail-fast: a caller gets every problem at once, and never an exception.
 * Rules that are deliberate and not obvious from the type:
 *
 *   - THE DOCUMENT IS JSON. Every value is a string, a finite number, a
 *     boolean, null, a plain object or an array; nothing is nested deeper
 *     than MAX_JSON_DEPTH levels; no string holds a NUL or half of a
 *     surrogate pair; no key is `__proto__`; an array holds its items and
 *     nothing else; no property is a getter. Each of those is refused by its
 *     path. What passes can be stored and serialised, and whatever it is —
 *     a getter that throws, a proxy — the validator answers with issues.
 *   - A definition never contains a secret. Anywhere in the document, a key
 *     that names one — `apiKey`, `x-api-key`, `accessToken`, `password`,
 *     `authorization`, `bearer`, `OPENAI_KEY` … in any casing or separator,
 *     and in compounds (`accessTokenValue`, `token_value`) — holding a value
 *     is an error. Name the secret instead (`apiKeySecretName`, as the
 *     kernel's own rows do): a key ending in `name`, `ref`, `id` or `env` is a
 *     pointer, not the secret. Neither is a key about a secret
 *     (`tokenExpiry`, `authorizationUrl`) nor a count of tokens
 *     (`maxOutputTokens`). The rule reads the key's name: a secret under an
 *     innocent key (`note`, `cookie`) is not caught, and it is deliberately
 *     over-inclusive — a status flag about secrets (`has_credentials`) has to
 *     be named without the word.
 *   - A grant says whether it is enabled. `enabled` is required on every
 *     tool, skill, sub-agent, external-tool and binding row: an omitted flag
 *     must not read as "disabled".
 *   - Nothing is duplicated where the stores keep it unique, and an agent is
 *     not its own sub-agent: both are constraints on the agent tables.
 *   - The value the validator returns matches the type at runtime — fields
 *     with a default that the caller omitted are filled in — and shares no
 *     object with the input.
 *   - The validator's enumeration and shape rules are the CHECK constraints
 *     on the agent tables (a tool's scope and approval mode, an audience's
 *     kind, a gate's shape, daily limits above zero, no self sub-agent).
 *     Where the tables have no CHECK — text of any length, a budget at or
 *     below zero, an empty string in a channel list, a sparse context config —
 *     it refuses nothing a stored row can hold, and warns instead where a
 *     runtime will not use the value as written.
 *   - An unknown binding kind passes with an unvalidated config, so a new
 *     surface needs no change here (DEC-121).
 */
import type {
  ActiveWhen,
  AgentDefinition,
  JsonObject,
  ToolCatalogEntry,
  ToolScope,
  ValidationIssue,
  ValidationResult,
} from "./types.ts";
import { loopPolicyError } from "./workspace-policy.ts";
import { API_VERSION, emptyDefinition } from "./types.ts";
import { isBrowserModelId } from "../browser-models.ts";

/** A definition is a shallow document. Deeper than this is not one, and is refused rather than walked. */
export const MAX_JSON_DEPTH = 64;
const TOOL_SCOPES: readonly string[] = ["self", "owned", "territory", "all"];
const APPROVAL_MODES: readonly string[] = ["off", "always", "smart"];
const AUDIENCE_KINDS: readonly string[] = ["contact_type", "role", "capability", "user"];
const REASONING_EFFORTS: readonly string[] = ["none", "minimal", "low", "medium", "high"];
/** Where a frontbase visitor embed can run (frontbase's own two kinds). */
export const FRONTBASE_VISITOR_RUNTIMES: readonly string[] = ["browser", "docker"];
const SECRET_MESSAGE = "A definition never contains a secret; name it instead (for example apiKeySecretName).";
const baseConsumer = "crm";

// ── JSON values ─────────────────────────────────────────────────────────────

/** A plain object (not an array, null, a Date, or an object whose prototype was changed). */
export function isJsonObject(value: unknown): value is JsonObject {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** A deep copy of a JSON value, so that two holders of it cannot change each other's. */
export function cloneJson<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== "object") return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Set a key on an object the contract builds. An ordinary assignment cannot
 * be used for a key that comes from data: assigning `obj["__proto__"]` changes
 * the object's prototype instead of adding the key.
 */
export function setKey<T>(target: { [key: string]: T }, key: string, value: T): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

// ── Secrets ─────────────────────────────────────────────────────────────────

/** A word that is a secret wherever it sits in a key, as a word of its own or inside a compound (`passwordHash`). */
const SECRET_WORDS = [
  "password",
  "passwd",
  "passcode",
  "passphrase",
  "secret",
  "credential",
  "creds",
  "authorization",
  "bearer",
  "jwt",
  "mnemonic",
  "privkey",
  "pwd",
];
/** Two words that are a secret when they sit next to each other. */
const SECRET_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["api", "key"],
  ["access", "key"],
  ["private", "key"],
  ["priv", "key"],
  ["client", "key"],
  ["encryption", "key"],
  ["signing", "key"],
  ["secret", "key"],
  ["account", "key"],
  ["subscription", "key"],
  ["functions", "key"],
  ["api", "hash"],
  ["seed", "phrase"],
];
/** Compounds written without a separator that no word rule above would split. */
const SECRET_COMPOUNDS = ["apikey", "apihash"];
/** A key ending in one of these points at a secret or names one; it does not hold it. */
const POINTER_SUFFIXES = new Set(["name", "ref", "reference", "id", "ids", "env", "envvar", "variable", "path", "file"]);
/** A word right after a secret's name that makes the key about the secret rather than the secret itself. */
const METADATA_AFTER = new Set([
  "type", "kind", "expiry", "expiration", "expires", "issuer", "audience", "url", "uri", "endpoint", "algorithm",
  "length", "ttl", "lifetime", "format", "encoding", "identifier", "policy", "rule", "rules", "hint", "field", "fields",
  "label", "mode", "status", "count", "version",
]);
/** Words that make a key about `token` a count, a budget or a size — not a credential. */
const TOKEN_COUNT_WORDS = new Set([
  "max", "min", "limit", "limits", "budget", "count", "counts", "usage", "total", "price", "cost", "daily", "per",
  "prompt", "completion", "output", "input", "window", "context", "estimate", "estimated", "remaining", "quota", "cap",
  "ratio", "rate", "size", "length",
]);
/** Words that make a `token` a cursor: where to resume, not who you are. */
const TOKEN_CURSOR_WORDS = new Set(["next", "page", "cursor", "continuation", "pagination", "resume", "bookmark"]);
/** Words that make a `token` a credential: what it is a token for. */
const CREDENTIAL_WORDS = new Set(["api", "auth", "access", "refresh", "session", "id", "identity", "bearer", "login", "signin", "oauth", "jwt"]);
/** What names a `…key` as a secret when it is not written in environment-variable style. */
const KEY_BEFORE = new Set(["openai", "anthropic", "supabase", "lovable", "service", "role"]);
/** `OPENAI_KEY`, `MEMORY_KEY`: an environment variable's name is how a secret is most often pasted in. */
const ENV_STYLE = /^[A-Z][A-Z0-9_]*$/;

/** Split a key into words: camelCase and digit boundaries become spaces, then separators do. */
function keyWords(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Za-z])(\d)/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 0);
}

/** Is a secret named at `words[i]`? Returns how many words the name takes, or 0. */
function secretNamedAt(words: string[], i: number): number {
  const word = words[i]!;
  for (const [a, b] of SECRET_PAIRS) {
    if (word === a && words[i + 1] === b) return 2;
  }
  if (SECRET_WORDS.some((secret) => word.includes(secret)) || SECRET_COMPOUNDS.some((compound) => word.includes(compound))) return 1;
  return 0;
}

/**
 * Does this key name a secret? See the module note for what the rule is and
 * is not. In short: a secret's name anywhere in the key; `token` in a
 * credential's company; `…key` in environment-variable style or after a
 * system's name. A key about a secret — its type, expiry, issuer or address —
 * is not one, and neither is a pointer to one.
 */
export function isSecretKey(key: string): boolean {
  const words = keyWords(key);
  const last = words.length - 1;
  if (last < 0) return false;
  if (POINTER_SUFFIXES.has(words[last]!)) return false;

  // A secret's name, as a word or as a pair of words.
  for (let i = 0; i <= last; i++) {
    const taken = secretNamedAt(words, i);
    if (taken === 0) continue;
    // `authorizationUrl`, `passwordPolicy`, `jwtIssuer`: about the secret, not it.
    if (METADATA_AFTER.has(words[i + taken] ?? "")) continue;
    return true;
  }

  for (let i = 0; i <= last; i++) {
    if (words[i] !== "token" && words[i] !== "tokens") continue;
    // a count, a budget, a size; or a cursor
    if (words.some((word) => TOKEN_COUNT_WORDS.has(word))) continue;
    if (TOKEN_CURSOR_WORDS.has(words[i - 1] ?? "")) continue;
    // metadata about the token
    if (METADATA_AFTER.has(words[i + 1] ?? "")) continue;
    const credentialBeside = CREDENTIAL_WORDS.has(words[i - 1] ?? "") || CREDENTIAL_WORDS.has(words[i + 1] ?? "");
    // `token_value`, `csrf_token`: the word alone is the secret. `api_tokens`: only in a credential's company.
    if (words[i] === "token" ? i === 0 || i === last || credentialBeside : credentialBeside) return true;
  }

  // `OPENAI_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `serviceKey`.
  if (words[last] === "key" && last > 0 && (ENV_STYLE.test(key) || KEY_BEFORE.has(words[last - 1]!))) return true;
  return false;
}

/** Is this value "nothing"? An empty secret is not a secret. */
function isEmptyValue(value: unknown): boolean {
  if (value === null || value === undefined || value === "") return true;
  if (Array.isArray(value)) return value.length === 0;
  if (isJsonObject(value)) return Object.keys(value).length === 0;
  return false;
}

/** A string no UTF-8 text column can hold: one with a NUL, or with half of a surrogate pair. */
const UNSTORABLE = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const IS_INDEX = /^(?:0|[1-9]\d*)$/;

/**
 * Walk a document without recursing, and report what is not JSON or must not
 * enter a definition: a non-JSON value, nesting past {@link MAX_JSON_DEPTH},
 * a NUL or a broken character in a string, a key named `__proto__`, an empty
 * slot in an array, a property an array cannot serialise, a property that runs
 * code when it is read — and, unless `secrets` is false, a key that names a
 * secret and holds a value.
 *
 * No property is read through a getter: one that would run code is reported
 * and skipped, so the walk cannot be made to throw by what it walks.
 */
export function scanJson(input: unknown, error: (path: string, message: string) => void, options: { secrets?: boolean } = {}): void {
  const secrets = options.secrets !== false;
  const stack: Array<{ value: unknown; path: string; depth: number }> = [{ value: input, path: "", depth: 0 }];
  while (stack.length > 0) {
    const { value, path, depth } = stack.pop()!;
    if (value === null || value === undefined) continue;
    if (typeof value === "boolean") continue;
    if (typeof value === "string") {
      if (value.includes("\u0000")) error(path, "holds a NUL character, which no text column can store");
      else if (UNSTORABLE.test(value)) error(path, "holds a broken character (half of a surrogate pair), which no text column can store");
      continue;
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) error(path, "is not a finite number; a definition is JSON");
      continue;
    }
    if (typeof value !== "object") {
      error(path, `is a ${typeof value}; a definition is JSON and cannot hold one`);
      continue;
    }
    if (depth > MAX_JSON_DEPTH) {
      error(path, `is nested more than ${MAX_JSON_DEPTH} levels deep`);
      continue;
    }
    if (Array.isArray(value)) {
      // Only the items survive serialisation. Anything else on the array —
      // its own `toJSON`, which would rewrite it, or any other extra key —
      // would be run or lost, so it is refused rather than carried.
      for (const key of Object.getOwnPropertyNames(value)) {
        if (key !== "length" && !IS_INDEX.test(key)) {
          error(`${path}.${key}`, "is not an item of this array; an array in a definition holds its items and nothing else");
        }
      }
      for (let i = value.length - 1; i >= 0; i--) {
        if (!(i in value)) {
          error(`${path}[${i}]`, "is an empty slot; an array in a definition is dense");
          continue;
        }
        const item = Object.getOwnPropertyDescriptor(value, String(i))!;
        if (item.get !== undefined || item.set !== undefined) {
          error(`${path}[${i}]`, "is a getter, which a definition cannot hold; a definition is JSON");
          continue;
        }
        if (item.value !== undefined) stack.push({ value: item.value, path: `${path}[${i}]`, depth: depth + 1 });
      }
      continue;
    }
    if (!isJsonObject(value)) {
      error(path, "must be a plain object; a definition is JSON");
      continue;
    }
    // Each property is read through its descriptor, so a getter never runs.
    // Keys are pushed in reverse so that problems come out in document order.
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const keys = Object.keys(descriptors);
    for (let i = keys.length - 1; i >= 0; i--) {
      const key = keys[i]!;
      const here = path ? `${path}.${key}` : key;
      if (key === "__proto__") {
        error(here, "cannot be a key: a holder that assigns keys would change its own prototype instead of storing it");
        continue;
      }
      const descriptor = descriptors[key]!;
      if (descriptor.get !== undefined || descriptor.set !== undefined) {
        error(here, "is a getter, which a definition cannot hold; a definition is JSON");
        continue;
      }
      const child = descriptor.value;
      if (secrets && isSecretKey(key) && !isEmptyValue(child)) error(here, SECRET_MESSAGE);
      if (child !== undefined) stack.push({ value: child, path: here, depth: depth + 1 });
    }
  }
}

/** An identifier has to travel inside a URL path and a tool name unencoded: no whitespace, no control character, and none of these. */
const UNSAFE_IN_URL = /[\s\x00-\x1f\x7f/\\?#%<>"{}|^`\[\]]/;
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Every secret-like key with a value, anywhere in a JSON value. */
export function findSecrets(value: unknown): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  scanJson(value, (path, message) => out.push({ path, message }), { secrets: true });
  return out;
}

// ── Collecting issues ────────────────────────────────────────────────────────

/** Anything that collects issues — the definition validator, or another adapter's. */
export interface IssueCollector {
  error(path: string, message: string): void;
}

class Collector {
  readonly issues: ValidationIssue[] = [];
  readonly warnings: ValidationIssue[] = [];
  error(path: string, message: string): void {
    this.issues.push({ path, message });
  }
  warn(path: string, message: string): void {
    this.warnings.push({ path, message });
  }
  /** Returns false (and records) when the value is not what the test wants. */
  expect(path: string, ok: boolean, message: string): boolean {
    if (!ok) this.error(path, message);
    return ok;
  }
}

type Checks = Collector & IssueCollector;

function isFiniteInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function text(c: IssueCollector, path: string, value: unknown): string | null {
  if (typeof value !== "string") {
    c.error(path, "must be a string");
    return null;
  }
  return value;
}

function nullableText(c: IssueCollector, path: string, value: unknown): string | null {
  return value === null || value === undefined ? null : text(c, path, value);
}

/** A string a row cannot be without: text, and not empty. */
function nonEmptyText(c: Checks, path: string, value: unknown): string | null {
  const s = text(c, path, value);
  if (s !== null) c.expect(path, s.length > 0, "must be a non-empty string");
  return s;
}

/** Text that may be absent or null, and is not empty where it is present: an id or a slug inside a grant. */
function optionalName(c: Checks, path: string, value: unknown): string | null {
  return value === null || value === undefined ? null : nonEmptyText(c, path, value);
}

/** A required boolean: absent is an error, not a default. */
function flag(c: Checks, path: string, value: unknown): boolean {
  if (typeof value !== "boolean") {
    c.error(path, "must be a boolean (true or false)");
    return false;
  }
  return value;
}

/** An optional boolean with a default. */
function optionalFlag(c: Checks, path: string, value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return flag(c, path, value);
}

/** An array whose items are strings. */
function stringList(c: IssueCollector, path: string, value: unknown): string[] {
  if (!Array.isArray(value)) {
    c.error(path, "must be an array of strings");
    return [];
  }
  const out: string[] = [];
  value.forEach((item, i) => {
    if (typeof item !== "string") {
      c.error(`${path}[${i}]`, "must be a string");
      return;
    }
    out.push(item);
  });
  return out;
}

/** An array of names: strings, and not empty. Absent or null is an empty array. */
function stringArray(c: IssueCollector, path: string, value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    c.error(path, "must be an array of non-empty strings");
    return [];
  }
  const out: string[] = [];
  value.forEach((item, i) => {
    if (typeof item !== "string" || item.length === 0) {
      c.error(`${path}[${i}]`, "must be a non-empty string");
      return;
    }
    out.push(item);
  });
  return out;
}

/**
 * An identifier that names a thing other systems put in a URL path and a tool
 * name (a slug, a consumer). It may not hold a character that has to be
 * encoded, or be `.` or `..`. Kebab-case is advised, not required: a stored
 * value that is merely unusual still has to validate.
 */
function identifier(c: Checks, path: string, value: unknown): string | null {
  const s = nonEmptyText(c, path, value);
  if (s === null) return null;
  const unsafe = s.match(UNSAFE_IN_URL);
  if (unsafe) {
    c.error(
      path,
      `may not hold whitespace, a control character, or any of / \\ ? # % < > " { } | ^ \u0060 [ ] (found ${JSON.stringify(unsafe[0])})`,
    );
    return null;
  }
  if (s === "." || s === "..") {
    c.error(path, 'may not be "." or "..": a URL path would resolve it away');
    return null;
  }
  if (!KEBAB.test(s)) c.warn(path, 'is not lowercase kebab-case; a slug in that form travels in URLs and tool names unencoded');
  return s;
}

/** An {@link ActiveWhen} gate: absent or null is always active; an empty list is kept as stored. */
export function parseActiveWhen(c: IssueCollector, path: string, value: unknown): ActiveWhen | null {
  if (value === undefined || value === null) return null;
  if (!isJsonObject(value)) {
    c.error(path, "must be an object or null");
    return null;
  }
  const out: ActiveWhen = {};
  for (const dimension of ["entityTypes", "routes", "channels"]) {
    const list = value[dimension];
    if (list === undefined) continue;
    // Kept as stored, an empty list included: the round trip must give back what the store holds.
    (out as Record<string, string[]>)[dimension] = stringList(c, `${path}.${dimension}`, list);
  }
  for (const key of Object.keys(value)) {
    // The column's CHECK allows these three and no other, and the engine's gate evaluates no other.
    if (!["entityTypes", "routes", "channels"].includes(key)) {
      c.error(`${path}.${key}`, "is not a gate dimension; a gate has entityTypes, routes and channels only");
    }
  }
  return out;
}

/**
 * The kernel's `context_config`. The engine's prompt builder runs any object
 * here: a config without `blocks` renders none, and a block that is not
 * `enabled` never renders. So a stored config that lacks a field is still
 * valid; what is refused is a value the builder would trip over — `blocks`
 * not an array — and fields of the wrong type.
 */
function parseContextConfig(c: Checks, path: string, value: unknown): void {
  if (value === null || value === undefined) return;
  if (!isJsonObject(value)) {
    c.error(path, "must be an object or null");
    return;
  }
  if (value.use_raw_template !== undefined) c.expect(`${path}.use_raw_template`, typeof value.use_raw_template === "boolean", "must be a boolean");
  const blocks = value.blocks;
  if (blocks === undefined) return;
  if (!Array.isArray(blocks)) {
    c.error(`${path}.blocks`, "must be an array of blocks; the engine iterates it on every turn");
    return;
  }
  blocks.forEach((b, i) => {
    const bp = `${path}.blocks[${i}]`;
    if (!isJsonObject(b)) {
      c.error(bp, "must be an object");
      return;
    }
    for (const key of ["id", "type", "title", "content"]) {
      if (b[key] !== undefined) c.expect(`${bp}.${key}`, typeof b[key] === "string", "must be a string");
    }
    if (b.enabled !== undefined) c.expect(`${bp}.enabled`, typeof b.enabled === "boolean", "must be a boolean");
    for (const key of ["fields", "detail_fields"]) {
      if (b[key] !== undefined) stringArray(c, `${bp}.${key}`, b[key]);
    }
    for (const key of ["max_messages", "token_budget"]) {
      if (b[key] !== undefined) c.expect(`${bp}.${key}`, isFiniteInt(b[key]) && (b[key] as number) >= 0, "must be a non-negative integer");
    }
    if (b.include_list_filters !== undefined) {
      c.expect(`${bp}.include_list_filters`, typeof b.include_list_filters === "boolean", "must be a boolean");
    }
  });
}

/** A whole number or null. The column has no CHECK, so anything is kept; not above zero is warned about, because the engine then uses its default. */
function budgetOrNull(c: Checks, path: string, value: unknown, what: string): number | null {
  if (value === null || value === undefined) return null;
  if (!isFiniteInt(value)) {
    c.error(path, "must be a whole number or null");
    return null;
  }
  if (value <= 0) c.warn(path, `is ${value}; the engine ${what} for anything not above zero — null says the same thing`);
  return value;
}

/** A whole number above zero, or null: what the column's CHECK (`agent_profiles_daily_*_limit_check`) allows. */
function positiveOrNull(c: Checks, path: string, value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (!isFiniteInt(value) || value <= 0) {
    c.error(path, "must be a whole number above zero, or null");
    return null;
  }
  return value;
}

/** A number or null. Being out of range is a warning: the value is stored as written. */
function numberOrNull(c: Checks, path: string, value: unknown, plausible: (n: number) => boolean, what: string): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    c.error(path, "must be a number or null");
    return null;
  }
  if (!plausible(value)) c.warn(path, `is ${value}; ${what}`);
  return value;
}

function parseBindingConfig(c: Checks, path: string, kind: string, config: unknown): void {
  if (config === undefined || config === null) {
    // Treated as an empty config; the value the validator returns carries `{}`.
    if (kind === "frontbase.visitor") {
      c.error(`${path}.runtime`, "is required: the embed needs to know where it runs (browser or docker)");
    }
    return;
  }
  if (!isJsonObject(config)) {
    c.error(path, "must be an object");
    return;
  }
  if (kind === "frontbase.visitor") {
    const instructions = config.instructions;
    if (instructions !== undefined && typeof instructions !== "string") {
      c.error(`${path}.instructions`, "must be a string");
    } else if (instructions === undefined || instructions.trim() === "") {
      c.warn(
        `${path}.instructions`,
        "The binding declares no public instructions. Nothing is derived from the private identity; the surface will use its own default text.",
      );
    }
    if (config.name !== undefined) {
      c.expect(`${path}.name`, typeof config.name === "string" && config.name.trim().length > 0, "must be a non-blank string");
    }
    if (config.clock !== undefined) c.expect(`${path}.clock`, typeof config.clock === "boolean", "must be a boolean");
    if (config.views !== undefined) c.expect(`${path}.views`, typeof config.views === "boolean", "must be a boolean");
    if (config.browserModel !== undefined) c.expect(`${path}.browserModel`, isBrowserModelId(config.browserModel), "must be a known browser model");
    const runtime = config.runtime;
    if (runtime === undefined || runtime === null) {
      c.error(`${path}.runtime`, "is required: the embed needs to know where it runs (browser or docker)");
    } else {
      c.expect(`${path}.runtime`, FRONTBASE_VISITOR_RUNTIMES.includes(runtime as string), `must be one of ${FRONTBASE_VISITOR_RUNTIMES.join(", ")}`);
    }
  }
  if (kind === "frontbase.workflow-node" && config.baseUrl !== undefined && config.baseUrl !== null) {
    let ok = false;
    if (typeof config.baseUrl === "string") {
      try {
        const url = new URL(config.baseUrl);
        ok = (url.protocol === "https:" || url.protocol === "http:") && url.username === "" && url.password === "";
      } catch {
        ok = false;
      }
    }
    c.expect(`${path}.baseUrl`, ok, "must be an http(s) URL without embedded credentials");
  }
}

/** A short description of a value for an error message. Never serialises an object. */
function describe(value: unknown): string {
  if (typeof value === "string") return value.length > 60 ? `${JSON.stringify(value.slice(0, 60))}…` : JSON.stringify(value);
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  if (typeof value === "object") return "an object";
  if (typeof value === "bigint") return `${value}n`;
  if (typeof value === "function" || typeof value === "symbol") return `a ${typeof value}`;
  return String(value);
}

function objectAt(parent: JsonObject, key: string): JsonObject {
  const value = parent[key];
  return isJsonObject(value) ? value : {};
}

/**
 * The definition, with every field the type requires present. Runs only on
 * input that passed validation, so each cast is backed by a check above.
 * An omitted field with a default is filled in with that default: the value
 * a caller receives never differs from its type at runtime.
 */
function normalise(input: JsonObject): AgentDefinition {
  const meta = objectAt(input, "metadata");
  const spec = objectAt(input, "spec");
  const behavior = objectAt(spec, "behavior");
  const model = { ...objectAt(spec, "model") };
  const limits = { ...objectAt(model, "limits") };
  const generation = { ...objectAt(model, "generation") };
  const prompt = objectAt(spec, "prompt");
  const base = emptyDefinition({
    slug: typeof meta.slug === "string" ? meta.slug : "",
    name: typeof meta.name === "string" ? meta.name : "",
    consumer: typeof meta.consumer === "string" && meta.consumer ? meta.consumer : baseConsumer,
    tenant: typeof meta.tenant === "string" ? meta.tenant : null,
  });
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  // A binding's config is an object, never absent; its key is a string, `""` where none was given.
  const bindings = list(spec.bindings).map((raw) => {
    const binding = raw as Record<string, unknown>;
    const filled: Record<string, unknown> = binding.config === undefined || binding.config === null ? { ...binding, config: {} } : { ...binding };
    if (filled.key === undefined) filled.key = "";
    return filled;
  });
  // Unknown keys of a grant, a block or a config are the caller's to carry;
  // only the keys a default fills are set here.
  return {
    ...base,
    ...input,
    apiVersion: API_VERSION,
    kind: "Agent",
    metadata: {
      ...base.metadata,
      ...meta,
      consumer: typeof meta.consumer === "string" && meta.consumer ? meta.consumer : baseConsumer,
      id: meta.id ?? null,
      tenant: meta.tenant ?? null,
      revision: meta.revision ?? null,
      isActive: meta.isActive ?? true,
      createdAt: meta.createdAt ?? null,
      orgId: meta.orgId ?? null,
      annotations: meta.annotations ?? {},
    } as unknown as AgentDefinition["metadata"],
    spec: {
      ...spec,
      identity: spec.identity,
      prompt: {
        ...prompt,
        template: prompt.template ?? null,
        contextConfig: prompt.contextConfig ?? null,
      },
      model: {
        ...model,
        account: model.account ?? null,
        model: model.model ?? null,
        fallbackAccount: model.fallbackAccount ?? null,
        visionAccount: model.visionAccount ?? null,
        limits: { ...limits, dailyTurns: limits.dailyTurns ?? null, dailyTokens: limits.dailyTokens ?? null },
        generation: {
          ...generation,
          temperature: generation.temperature ?? null,
          topP: generation.topP ?? null,
          maxOutputTokens: generation.maxOutputTokens ?? null,
          reasoningEffort: generation.reasoningEffort ?? null,
        },
      },
      behavior: {
        ...behavior,
        passthroughMode: behavior.passthroughMode ?? false,
        showToolCalls: behavior.showToolCalls ?? true,
        exposeAsTool: behavior.exposeAsTool ?? false,
        toolLabel: behavior.toolLabel ?? null,
        toolDescription: behavior.toolDescription ?? null,
        sortOrder: behavior.sortOrder ?? 100,
        avatar: behavior.avatar ?? null,
      },
      channels: list(spec.channels),
      audiences: list(spec.audiences),
      tools: list(spec.tools),
      skills: list(spec.skills),
      subAgents: list(spec.subAgents),
      externalTools: list(spec.externalTools),
      bindings,
      loop: cloneJson(objectAt(spec, "loop")),
    } as unknown as AgentDefinition["spec"],
  };
}

/**
 * Run one of this contract's parsers. Each reads nothing through a getter,
 * and should anything else in the input throw when it is read — a proxy, a
 * getter reached by a later field check — the result is a refusal, never an
 * exception.
 */
export function refusing<T>(parse: () => ValidationResult<T>): ValidationResult<T> {
  try {
    return parse();
  } catch (error) {
    const why = error instanceof Error ? error.message : typeof error;
    return { ok: false, value: null, warnings: [], issues: [{ path: "", message: `could not be read: ${why}` }] };
  }
}

/** Validate untrusted input as an {@link AgentDefinition}. Never throws; see {@link refusing}. */
export function parseAgentDefinition(input: unknown): ValidationResult<AgentDefinition> {
  return refusing(() => validateAgentDefinition(input));
}

function validateAgentDefinition(input: unknown): ValidationResult<AgentDefinition> {
  const c = new Collector();
  if (!isJsonObject(input)) {
    c.error("", "must be an object");
    return { ok: false, value: null, warnings: [], issues: c.issues };
  }
  scanJson(input, c.error.bind(c));
  c.expect("apiVersion", input.apiVersion === API_VERSION, `must be "${API_VERSION}" (got ${describe(input.apiVersion)})`);
  c.expect("kind", input.kind === "Agent", 'must be "Agent"');

  // ── metadata ──
  const meta = input.metadata;
  if (!isJsonObject(meta)) {
    c.error("metadata", "must be an object");
  } else {
    optionalName(c, "metadata.id", meta.id);
    if (typeof meta.slug === "string" && meta.slug.length > 0) identifier(c, "metadata.slug", meta.slug);
    else c.error("metadata.slug", "is required");
    const name = text(c, "metadata.name", meta.name);
    if (name !== null) c.expect("metadata.name", name.trim().length > 0, "is required");
    // Who owns the agent; `crm` where the caller said nothing.
    if (meta.consumer !== undefined) identifier(c, "metadata.consumer", meta.consumer);
    nullableText(c, "metadata.tenant", meta.tenant);
    if (meta.revision !== null && meta.revision !== undefined) {
      c.expect("metadata.revision", isFiniteInt(meta.revision) && meta.revision > 0, "must be a whole number above zero, or null");
    }
    if (meta.isActive !== undefined) flag(c, "metadata.isActive", meta.isActive);
    nullableText(c, "metadata.createdAt", meta.createdAt);
    if (meta.orgId !== null && meta.orgId !== undefined) {
      c.expect("metadata.orgId", isFiniteInt(meta.orgId), "must be a whole number or null");
    }
    if (meta.annotations !== undefined) c.expect("metadata.annotations", isJsonObject(meta.annotations), "must be an object");
  }
  // An agent cannot be attached to itself as a sub-agent.
  const ownId = isJsonObject(meta) ? meta.id : undefined;

  // ── spec ──
  const spec = input.spec;
  if (!isJsonObject(spec)) {
    c.error("spec", "must be an object");
  } else {
    const identity = spec.identity;
    if (!isJsonObject(identity)) {
      c.error("spec.identity", "must be an object");
    } else {
      for (const field of ["persona", "objectives", "guardrails", "businessContext"]) {
        c.expect(`spec.identity.${field}`, typeof identity[field] === "string", "must be a string");
      }
    }

    const prompt = spec.prompt;
    if (!isJsonObject(prompt)) {
      c.error("spec.prompt", "must be an object");
    } else {
      nullableText(c, "spec.prompt.template", prompt.template);
      parseContextConfig(c, "spec.prompt.contextConfig", prompt.contextConfig);
    }

    const model = spec.model;
    if (!isJsonObject(model)) {
      c.error("spec.model", "must be an object");
    } else {
      for (const field of ["account", "model", "fallbackAccount", "visionAccount"]) {
        nullableText(c, `spec.model.${field}`, model[field]);
      }
      // The two sub-objects may be left out whole: their fields then take their defaults.
      const limits = model.limits;
      if (limits !== undefined && !isJsonObject(limits)) {
        c.error("spec.model.limits", "must be an object");
      } else if (isJsonObject(limits)) {
        positiveOrNull(c, "spec.model.limits.dailyTurns", limits.dailyTurns);
        positiveOrNull(c, "spec.model.limits.dailyTokens", limits.dailyTokens);
      }
      const gen = model.generation;
      if (gen !== undefined && !isJsonObject(gen)) {
        c.error("spec.model.generation", "must be an object");
      } else if (isJsonObject(gen)) {
        numberOrNull(c, "spec.model.generation.temperature", gen.temperature, (n) => n >= 0 && n <= 2, "providers usually take a value from 0 to 2");
        numberOrNull(c, "spec.model.generation.topP", gen.topP, (n) => n > 0 && n <= 1, "providers usually take a value above 0 and at most 1");
        numberOrNull(c, "spec.model.generation.maxOutputTokens", gen.maxOutputTokens, (n) => Number.isSafeInteger(n) && n > 0, "providers take a whole number of tokens above zero");
        if (gen.reasoningEffort !== null && gen.reasoningEffort !== undefined) {
          c.expect("spec.model.generation.reasoningEffort", REASONING_EFFORTS.includes(gen.reasoningEffort as string), "must be one of none, minimal, low, medium, high, or null");
        }
      }
    }

    const behavior = spec.behavior;
    if (!isJsonObject(behavior)) {
      c.error("spec.behavior", "must be an object");
    } else {
      if (behavior.passthroughMode !== undefined) flag(c, "spec.behavior.passthroughMode", behavior.passthroughMode);
      if (behavior.showToolCalls !== undefined) flag(c, "spec.behavior.showToolCalls", behavior.showToolCalls);
      if (behavior.exposeAsTool !== undefined) flag(c, "spec.behavior.exposeAsTool", behavior.exposeAsTool);
      nullableText(c, "spec.behavior.toolLabel", behavior.toolLabel);
      nullableText(c, "spec.behavior.toolDescription", behavior.toolDescription);
      if (behavior.sortOrder !== undefined) c.expect("spec.behavior.sortOrder", isFiniteInt(behavior.sortOrder), "must be a whole number");
      nullableText(c, "spec.behavior.avatar", behavior.avatar);
    }

    if (!Array.isArray(spec.channels)) c.error("spec.channels", "must be an array of strings");
    else stringList(c, "spec.channels", spec.channels);

    // ── audiences ──
    const audiences = spec.audiences;
    if (!Array.isArray(audiences)) {
      c.error("spec.audiences", "must be an array");
    } else {
      const seen = new Set<string>();
      audiences.forEach((a, i) => {
        const p = `spec.audiences[${i}]`;
        if (!isJsonObject(a)) {
          c.error(p, "must be an object");
          return;
        }
        c.expect(`${p}.kind`, AUDIENCE_KINDS.includes(a.kind as string), "must be one of contact_type, role, capability, user");
        text(c, `${p}.target`, a.target);
        const key = JSON.stringify([a.kind, a.target]);
        if (seen.has(key)) c.error(p, `repeats the audience (${String(a.kind)}, ${String(a.target)})`);
        seen.add(key);
      });
    }

    // ── tools ──
    const tools = spec.tools;
    if (!Array.isArray(tools)) {
      c.error("spec.tools", "must be an array");
    } else {
      const seen = new Set<string>();
      tools.forEach((t, i) => {
        const p = `spec.tools[${i}]`;
        if (!isJsonObject(t)) {
          c.error(p, "must be an object");
          return;
        }
        const ref = nonEmptyText(c, `${p}.ref`, t.ref);
        if (ref !== null) {
          if (seen.has(ref)) c.error(p, `grants the tool ${ref} twice`);
          seen.add(ref);
        }
        flag(c, `${p}.enabled`, t.enabled);
        if (t.scope !== undefined && t.scope !== null) {
          c.expect(`${p}.scope`, TOOL_SCOPES.includes(t.scope as string), "must be one of self, owned, territory, all");
        }
        parseActiveWhen(c, `${p}.activeWhen`, t.activeWhen);
        if (t.approvalMode !== undefined && t.approvalMode !== null) {
          c.expect(`${p}.approvalMode`, APPROVAL_MODES.includes(t.approvalMode as string), "must be one of off, always, smart, or null");
        }
      });
    }

    // ── skills ──
    const skills = spec.skills;
    if (!Array.isArray(skills)) {
      c.error("spec.skills", "must be an array");
    } else {
      const seen = new Set<string>();
      skills.forEach((s, i) => {
        const p = `spec.skills[${i}]`;
        if (!isJsonObject(s)) {
          c.error(p, "must be an object");
          return;
        }
        const r = s.ref;
        if (!isJsonObject(r)) {
          c.error(`${p}.ref`, "must be an object with an id and/or a slug");
        } else {
          optionalName(c, `${p}.ref.id`, r.id);
          optionalName(c, `${p}.ref.slug`, r.slug);
          const key = typeof r.id === "string" && r.id ? `id:${r.id}` : typeof r.slug === "string" && r.slug ? `slug:${r.slug}` : null;
          if (key === null) {
            c.error(`${p}.ref`, "needs an id or a slug");
          } else if (seen.has(key)) {
            c.error(p, `grants the skill ${key} twice`);
          } else {
            seen.add(key);
          }
        }
        flag(c, `${p}.enabled`, s.enabled);
        parseActiveWhen(c, `${p}.activeWhen`, s.activeWhen);
      });
    }

    // ── sub-agents ──
    const subAgents = spec.subAgents;
    if (!Array.isArray(subAgents)) {
      c.error("spec.subAgents", "must be an array");
    } else {
      const seen = new Set<string>();
      subAgents.forEach((s, i) => {
        const p = `spec.subAgents[${i}]`;
        if (!isJsonObject(s)) {
          c.error(p, "must be an object");
          return;
        }
        const ref = nonEmptyText(c, `${p}.ref`, s.ref);
        if (ref !== null) {
          if (seen.has(ref)) c.error(p, `attaches the agent ${ref} twice`);
          seen.add(ref);
          // The column's CHECK: `profile_id <> subagent_profile_id`.
          if (ref === ownId) c.error(`${p}.ref`, "is this agent itself: an agent cannot be its own sub-agent");
        }
        flag(c, `${p}.enabled`, s.enabled);
        nullableText(c, `${p}.descriptionOverride`, s.descriptionOverride);
        budgetOrNull(c, `${p}.deadlineMs`, s.deadlineMs, "uses its default deadline");
        budgetOrNull(c, `${p}.maxSteps`, s.maxSteps, "uses its default step cap");
      });
    }

    // ── external tools ──
    const externalTools = spec.externalTools;
    if (!Array.isArray(externalTools)) {
      c.error("spec.externalTools", "must be an array");
    } else {
      const seen = new Set<string>();
      externalTools.forEach((t, i) => {
        const p = `spec.externalTools[${i}]`;
        if (!isJsonObject(t)) {
          c.error(p, "must be an object");
          return;
        }
        const ref = nonEmptyText(c, `${p}.ref`, t.ref);
        if (ref !== null) {
          if (seen.has(ref)) c.error(p, `attaches the external tool ${ref} twice`);
          seen.add(ref);
        }
        flag(c, `${p}.enabled`, t.enabled);
      });
    }

    // ── bindings ──
    const bindings = spec.bindings;
    if (!Array.isArray(bindings)) {
      c.error("spec.bindings", "must be an array");
    } else {
      const seen = new Set<string>();
      bindings.forEach((b, i) => {
        const p = `spec.bindings[${i}]`;
        if (!isJsonObject(b)) {
          c.error(p, "must be an object");
          return;
        }
        const kind = nonEmptyText(c, `${p}.kind`, b.kind);
        if (kind === null) return;
        // Absent means `""` — the one binding of its kind. Anything else must be the string it is stored as.
        const key = b.key === undefined ? "" : text(c, `${p}.key`, b.key);
        if (key !== null) {
          // A pair, not a joined string: no key can collide with another through the separator.
          const pair = JSON.stringify([kind, key]);
          if (seen.has(pair)) c.error(p, `repeats the binding (${kind}, ${key})`);
          seen.add(pair);
        }
        parseBindingConfig(c, `${p}.config`, kind, b.config);
        flag(c, `${p}.enabled`, b.enabled);
      });
    }

    // ── loop settings ──
    // The section may be left out whole; it is then `{}`. Every key inside it
    // is optional: an absent key is the runtime's default, which is what the
    // agent table's column means too. A runtime cuts a value above its own
    // limit; the compile says so.
    if (spec.loop !== undefined && !isJsonObject(spec.loop)) {
      c.error("spec.loop", "must be an object");
    } else if (isJsonObject(spec.loop)) {
      const policyError = loopPolicyError(spec.loop);
      if (policyError) c.error("spec.loop", policyError);
      const mode = spec.loop.toolCalling;
      if (mode === null) {
        c.error("spec.loop.toolCalling", "must be one of native, text, auto; leave it out for the runtime's default");
      } else if (mode !== undefined) {
        c.expect("spec.loop.toolCalling", mode === "native" || mode === "text" || mode === "auto", "must be one of native, text, auto");
      }
      budgetOrNull(c, "spec.loop.maxToolSteps", spec.loop.maxToolSteps, "uses its default step cap");
      budgetOrNull(c, "spec.loop.turnBudgetMs", spec.loop.turnBudgetMs, "uses its default turn budget");
    }
  }

  if (c.issues.length > 0) return { ok: false, value: null, warnings: c.warnings, issues: c.issues };
  // A copy: the value must not change under the caller when the input does.
  return { ok: true, value: cloneJson(normalise(input)), warnings: c.warnings };
}

/** Validate untrusted input as a {@link ToolCatalogEntry} (one row of a consumer's mirrored tool catalog). Never throws; see {@link refusing}. */
export function parseToolCatalogEntry(input: unknown): ValidationResult<ToolCatalogEntry> {
  return refusing(() => validateToolCatalogEntry(input));
}

function validateToolCatalogEntry(input: unknown): ValidationResult<ToolCatalogEntry> {
  const c = new Collector();
  if (!isJsonObject(input)) {
    c.error("", "must be an object");
    return { ok: false, value: null, warnings: [], issues: c.issues };
  }
  scanJson(input, c.error.bind(c));
  const consumer = identifier(c, "consumer", input.consumer);
  const name = nonEmptyText(c, "name", input.name);
  const label = nullableText(c, "label", input.label);
  const description = nullableText(c, "description", input.description);
  if (input.action !== null && input.action !== undefined) {
    c.expect("action", input.action === "read" || input.action === "write", 'must be "read", "write" or null');
  }
  const scopes = stringArray(c, "scopes", input.scopes);
  for (const scope of scopes) {
    if (!TOOL_SCOPES.includes(scope)) c.error("scopes", `${scope} is not a tool scope (self, owned, territory, all)`);
  }
  const alwaysOn = optionalFlag(c, "alwaysOn", input.alwaysOn, false);
  c.expect("meta", input.meta === undefined || isJsonObject(input.meta), "must be an object");
  if (c.issues.length > 0) return { ok: false, value: null, warnings: c.warnings, issues: c.issues };
  return {
    ok: true,
    value: {
      consumer: consumer ?? "",
      name: name ?? "",
      label,
      description,
      action: (input.action as "read" | "write" | null) ?? null,
      scopes: scopes.filter((s) => TOOL_SCOPES.includes(s)) as ToolScope[],
      alwaysOn,
      meta: cloneJson((input.meta ?? {}) as JsonObject),
    },
    warnings: c.warnings,
  };
}
