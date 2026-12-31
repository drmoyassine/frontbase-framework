// Reuse the framework build tools without installing a second set of dependencies.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root=fileURLToPath(new URL('../cf-full/',import.meta.url));
const require=createRequire(join(root,'package.json'));
await require('esbuild').build({
  entryPoints:[fileURLToPath(new URL('./worker.mjs',import.meta.url))],
  absWorkingDir:root, nodePaths:[join(root,'node_modules')],
  outfile:fileURLToPath(new URL('./dist/worker.mjs',import.meta.url)),
  bundle:true,platform:'browser',target:'es2022',minify:true,format:'esm',
  define:{'process.env.NODE_ENV':'"production"'},
});
