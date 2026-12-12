# Frontbase rendering fixtures

These 15 layouts cover twelve exported pages, two Liquid and query examples, and an AuthForm with a Repeater. The [manifest](manifest.json) records the framework renderer, local inputs, fixed context, byte lengths and SHA-256 hashes. Each stored HTML file contains the page body produced by `renderPage()`. The engine wraps that body in a separate document.

After building the workspace, run these checks from the repository root.

```sh
node packages/edge-core/test/parity.mjs
node packages/compiler/test/migrate.mjs
```

For an intentional rendering change, inspect every changed element against the pinned output and renderer source. Run `node scripts/regen-golden.mjs` from a clean, built revision, review the complete diff and commit the manifest and bodies together. The separate [0.5.0 reference](../docs/evidence/release-050-baseline.json) stays fixed. Regenerating the corpus cannot change that reference.
