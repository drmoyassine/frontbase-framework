import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

/**
 * Builds the client-hydration bundle (`dist/hydrate.js` + `dist/entry-*.css`)
 * that published pages and the builder canvas load from /static/react/.
 *
 * The builder canvas has separate fallbacks controlled by the
 * `isBuilderCanvas` gate in @frontbase/types and the boot-order deferral in
 * src/entry.tsx.
 *
 * The 8 aliases are MANDATORY: the sub-packages import `@frontbase/types` and
 * `@frontbase/liquid-core` themselves, and none of the 8 are published or
 * workspace-linked. Bare imports (recharts, liquidjs, lucide-react, …)
 * resolve by walking up from `packages/console/packages/*` into
 * `packages/console/node_modules` — so those packages must stay physically
 * nested under the console. Check both the canvas and published pages
 * after dependency changes. Keep React and the JSX transform in production
 * mode so the browser bundle excludes development diagnostics.
 */
const P = (p: string) => path.resolve(__dirname, '../console/packages', p);

export default defineConfig({
    plugins: [react()],
    resolve: {
        // These dependencies are installed and pinned in this package. All
        // imported component packages must share its dispatcher/query context.
        dedupe: ['react', 'react-dom', '@tanstack/react-query'],
        alias: {
            '@': path.resolve(__dirname, './src'),
            '@frontbase/types': P('types/src/index.ts'),
            '@frontbase/datatable': P('datatable/src/index.ts'),
            '@frontbase/infolist': P('infolist/src/index.ts'),
            '@frontbase/form': P('form/src/index.ts'),
            '@frontbase/chart': P('chart/src/index.ts'),
            '@frontbase/kpicard': P('kpicard/src/index.ts'),
            '@frontbase/grid': P('grid/src/index.ts'),
            '@frontbase/liquid-core': P('liquid-core/src/index.ts'),
        },
        // Other bare dependencies continue resolving from the console packages.
    },
    build: {
        outDir: 'dist',
        emptyOutDir: true,
        rollupOptions: {
            input: 'src/entry.tsx',
            output: {
                // Fixed name: the worker routes /static/react/hydrate.js to
                // exactly this file (the CSS hash is free to change — the
                // serving route globs entry-*.css).
                entryFileNames: 'hydrate.js',
                chunkFileNames: '[name]-[hash].js',
                assetFileNames: '[name]-[hash][extname]',
            },
        },
    },
});
