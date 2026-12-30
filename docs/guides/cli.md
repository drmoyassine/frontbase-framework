# Frontbase CLI

[Documentation](../README.md) / CLI

## `init <name>`

For a full application, use the public framework package. The pinned example uses the 0.8.0 Developer Preview.

```sh
npx --yes --package @frontbase-framework/frontbase@0.8.0 frontbase init my-app --full
cd my-app
npm install
npx frontbase deploy --target docker --dry-run
```

See [your first app](getting-started.md) for startup and administrator setup. The full package defaults to `--full`. For a component project use `--pure` for the engine and compiler, or `--with-infra` for infrastructure wiring. Run one variant per new folder.

The following examples use the local `frontbase` executable from an installed project. Component commands require component sources and a manifest where indicated. Use `npx frontbase --help` to list the available options.

## `check [path]`

Validate component schemas and TypeScript.

```bash
npx frontbase check            # human output
npx frontbase check --json     # agent JSON
npx frontbase check --typecheck  # also run tsc --noEmit
```

Reports `MISSING_SCHEMA`, `UNSUPPORTED_ZOD`, `TS####` diagnostics with precise
`file:line`. Exits non-zero on errors.

Diagnostic codes:
- `MISSING_SCHEMA` — component file has no `export const Schema = z.object({...})`. **Fixable.**
- `UNSUPPORTED_ZOD` — a Zod construct the compiler can't extract (union/record/etc.).
- `TS####` — TypeScript compile errors (with `--typecheck`).

## `lint [path]`

Custom Frontbase rules (AST-driven).

```bash
npx frontbase lint
npx frontbase lint --rules FB001,FB003
```

| Rule | Severity | What it catches |
|---|---|---|
| `FB001` no-browser-globals | error | `window`/`document` in engine components |
| `FB002` anchor-navigation | warning | JS-driven nav (`data-navigate-to`) without an `<a href>` |
| `FB003` describe-every-prop | warning | a `Schema` property missing `.describe()` |

## `simulate <manifestPath>`

Render a page locally in a given provider mode (M1.4).

```bash
npx frontbase simulate src/manifest.ts --path /products --provider proxy
npx frontbase simulate src/manifest.ts --serve --port 3000
```

Provider modes: `direct` (edge), `proxy` (SW's HTTP data path), `draft` (in-memory).
The same page renders byte-identically across all three.

> **`--serve` optional dependency.** One-shot `simulate` (render + exit) needs
> nothing extra. The long-running `--serve` mode starts an HTTP server via
> [`@hono/node-server`](https://www.npmjs.com/package/@hono/node-server), which is a
> **peer/optional dep** — it is *not* installed with the compiler. Install it only if
> you use `--serve`:
> ```bash
> npm i -D @hono/node-server        # or: pnpm add -D @hono/node-server
> ```
> It's lazy-imported (`simulate.ts` `serve()`), so the compiler builds and every
> other command runs without it; `--serve` prints a clear "install @hono/node-server"
> message if it's missing.

## `emit-sw <entry>`

Emit a content-hash-versioned `sw.js` from a SW entry module.

```bash
npx frontbase emit-sw src/sw.ts --out dist --json
```

Emits `dist/sw.<hash>.js`; the hash changes iff the bundle content changes.
Budget: < 150 KB min+gzip.

## `deploy [path]`

In a generated full app, run these checks independently from the project folder.

```sh
npx frontbase deploy --target docker --dry-run
npx frontbase deploy --target cloudflare --dry-run
npx frontbase deploy --target vercel --dry-run
```

Docker validates Compose. Cloudflare runs local Worker validation. Vercel stages the application under `.frontbase/vercel`. See the generated README for required storage and secrets before a live deployment. On a fresh Docker project, use `--interactive` without `--dry-run` to choose services.

### Framework checkout deployment

The repository has additional deployment scripts for maintainers. Use [console and host deployment](console-and-deploy.md) for those flows. Prefer interactive setup or private secret inputs. Keep passwords out of command history.

### `--target vercel` / `--target deno` — dispatch to the per-host scripts

From a framework checkout, the deployment scripts build and check `examples/cf-full`. Use `--dry-run` to run local gates before making any host changes. These scripts accept project settings and private input over stdin. See [deployment from a checkout](console-and-deploy.md#deploying-to-other-hosts-vercel-deno-deploy) for host-specific options.

The generated npm app has its own Vercel deployment path. Deno requires the framework checkout.
