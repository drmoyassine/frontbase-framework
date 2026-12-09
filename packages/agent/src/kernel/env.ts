/**
 * Deployment settings — the one place the kernel reads or keeps one.
 *
 * A setting is what a host fixes for the place the engine runs: the address of
 * the database, a model key, a turn's time budget. Three kernel modules used to
 * read them with `Deno.env`, which tied the engine to Deno. The engine is now
 * taken as it is by hosts that are not Deno (DEC-012), so no kernel module but
 * this one names `Deno` or `process`.
 *
 * Where a setting is looked for, in order:
 *   1. the store a host handed over ({@linkcode configureEnv}). A host that has
 *      no environment of its own, or wants one source of truth, supplies one;
 *      from then on the kernel reads and keeps settings there only.
 *   2. the host's own environment: Deno's where the runtime has one and permits
 *      it, then Node's.
 *
 * Nothing is cached. Every read asks again, so a secret kept while the process
 * runs (secrets-provider) is seen by the next read.
 *
 * Three limits differ in time, not in place: the main turn's time budget and a
 * sub-agent's step cap and time budget are read once, when agent-profile.ts
 * loads, as they always were. A store handed over after that does not change
 * them.
 */

/** Where a host keeps its settings. */
export interface EnvStore {
  /** The value under `name`, or undefined when the host has none. */
  get(name: string): string | undefined;
  /**
   * Keep a value under `name` (secrets-provider does this while the process
   * runs). Left out on a host whose settings are fixed; a write is then
   * refused rather than dropped.
   */
  set?(name: string, value: string): void;
}

type DenoEnv = {
  get?(name: string): string | undefined;
  set?(name: string, value: string): void;
};
type NodeEnv = Record<string, string | undefined>;

// Cast globalThis FIRST, then read the property off the cast type: direct
// `globalThis.Deno` does not type-check where no Deno types are in scope
// (TS7017), and the published declarations must not name a runtime the
// consumer may not have. Nothing here is evaluated until a function runs, so
// importing this module touches no global.
function denoEnv(): DenoEnv | undefined {
  return (globalThis as { Deno?: { env?: DenoEnv } }).Deno?.env;
}

function nodeEnv(): NodeEnv | undefined {
  return (globalThis as { process?: { env?: NodeEnv } }).process?.env;
}

let store: EnvStore | null = null;

/** A setting's value. Undefined: the host has none under that name. */
export function envGet(name: string): string | undefined {
  if (store) return store.get(name);
  const deno = denoEnv();
  if (deno?.get) {
    try {
      const value = deno.get(name);
      if (value !== undefined) return value;
    } catch {
      /* a runtime that has Deno.env but withholds it: the next store answers */
    }
  }
  return nodeEnv()?.[name];
}

/**
 * Keep a setting where the kernel will read it.
 *
 * With a store handed over, it is kept there and nowhere else: the host said
 * where settings live. Without one, both of the host's idioms are written when
 * it has both, because the kernel reads either and a consumer's tools may read
 * Node's directly (the reason secrets-provider wrote two before).
 */
export function envSet(name: string, value: string): void {
  if (store) {
    if (!store.set) {
      throw new Error(
        `[kernel] the configured settings store cannot keep "${name}": it has no set()`,
      );
    }
    store.set(name, value);
    return;
  }
  const deno = denoEnv();
  if (deno?.set) {
    try {
      deno.set(name, value);
    } catch {
      /* a runtime that withholds its environment cannot be written either */
    }
  }
  const node = nodeEnv();
  if (node) node[name] = value;
}

/**
 * Hand the kernel a store for its settings, or `null` to read and write the
 * host's own environment again.
 *
 * Call it before the first turn. Three limits are read when agent-profile.ts
 * loads (see the top of this file), so a store for those must be handed over
 * before that module is imported.
 */
export function configureEnv(next: EnvStore | null): void {
  store = next;
}
