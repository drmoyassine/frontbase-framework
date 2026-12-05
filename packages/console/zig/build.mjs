// Rebuild the committed browser module with Zig 0.14.1.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const compiler = process.env.ZIG || 'zig';
const cwd = fileURLToPath(new URL('.', import.meta.url));
const version = spawnSync(compiler, ['version'], { encoding: 'utf8' });
if (version.error || version.stdout?.trim() !== '0.14.1') {
  throw new Error('Set ZIG to the Zig 0.14.1 executable.');
}
// Each unsigned length in a WASM custom section uses LEB128 encoding.
function encodeLength(value) {
  const bytes = [];
  do {
    const part = value % 128;
    value = Math.floor(value / 128);
    bytes.push(part + (value ? 128 : 0));
  } while (value);
  return Buffer.from(bytes);
}

function includeLicense(moduleBytes) {
  const name = Buffer.from('license');
  const notices = readFileSync(join(cwd, 'THIRD-PARTY-LICENSES.txt'), 'utf8').replace(/\r\n/g, '\n');
  const payload = Buffer.concat([encodeLength(name.length), name, Buffer.from(notices)]);
  return Buffer.concat([moduleBytes, Buffer.from([0]), encodeLength(payload.length), payload]);
}

const temporary = mkdtempSync(join(tmpdir(), 'frontbase-qwen-wasm-'));
const args = [
  'build-exe', 'qwen35.zig', '-target', 'wasm32-freestanding',
  '-mcpu=baseline+simd128', '-O', 'ReleaseFast', '-fno-entry', '-rdynamic',
  '--export-memory', '--stack', '1048576', '-fstrip', '-femit-bin=' + join(temporary, 'qwen35.wasm'),
  '--cache-dir', join(temporary, 'cache'), '--global-cache-dir', join(temporary, 'global'),
];
try {
  const result = spawnSync(compiler, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Zig WASM compilation failed');
  writeFileSync(join(cwd, 'qwen35.wasm'), includeLicense(readFileSync(join(temporary, 'qwen35.wasm'))));
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
