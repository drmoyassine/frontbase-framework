// Exercise the actual relaxed-SIMD instruction on the host's WebAssembly engine.
// ZIG must point to the same Zig 0.14.1 compiler used by build.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WASI } from 'node:wasi';

const temporary = mkdtempSync(join(tmpdir(), 'frontbase-relaxed-dot-test-'));
try {
    const wasm = join(temporary, 'kernel-tests.wasm');
    const result = spawnSync(process.env.ZIG || 'zig', [
        'test', 'kernels.zig', '-target', 'wasm32-wasi',
        '-mcpu=baseline+simd128+relaxed_simd', '-O', 'ReleaseFast',
        '--stack', '2097152', '--test-filter', 'signed-byte', '--test-no-exec', '-femit-bin=' + wasm,
        '--cache-dir', join(temporary, 'cache'), '--global-cache-dir', join(temporary, 'global'),
    ], { cwd: fileURLToPath(new URL('.', import.meta.url)), stdio: 'inherit' });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, 'could not compile Zig tests for WASI');
    const wasi = new WASI({ version: 'preview1', args: ['kernel-tests'], returnOnExit: true });
    const { instance } = await WebAssembly.instantiate(readFileSync(wasm), wasi.getImportObject());
    assert.equal(wasi.start(instance), 0, 'relaxed SIMD arithmetic tests failed');
} finally {
    rmSync(temporary, { recursive: true, force: true });
}
