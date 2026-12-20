import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Run in a fresh process so a cached dispatcher cannot hide a circular import.
const dispatcher = new URL('../dist/api/site-publication-runtime.js', import.meta.url).href;
const guard = registerHooks({
    load(url, context, next) {
        assert.notEqual(url, dispatcher, 'Chunk resolution must load independently of the publication dispatcher');
        return next(url, context);
    },
});
try {
    await import('../dist/api/site-publication-chunk-runtime.js');
} finally {
    guard.deregister();
}
