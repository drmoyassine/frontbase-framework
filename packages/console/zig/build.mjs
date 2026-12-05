// Rebuild the committed browser modules with Zig 0.14.1.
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
const shared = ['--shared-memory', '--max-memory=2147483648'];
// The first 64 KiB belong to the helper's linker data and initialization guard.
// Each helper switches to a disjoint, coordinator-allocated stack before work.
const targets = [
  { name: 'qwen35', source: 'qwen35', shared: false, flags: ['--export-memory', '--stack', '1048576'] },
  { name: 'qwen35-smp', source: 'qwen35', shared: true,
    flags: [...shared, '--export-memory', '--global-base=65536', '--stack', '1048576'] },
  { name: 'qwen35-worker', source: 'worker', shared: true,
    flags: [...shared, '--import-memory', '--global-base=1024', '--stack', '16384', '--export=__stack_pointer'] },
];
// Keep standard SIMD128 modules for engines without relaxed byte dot products.
const modules = targets.flatMap(target => [
  { ...target, cpu: '' },
  { ...target, name: target.name + '-rdot', cpu: '+relaxed_simd' },
]);
try {
  for (const module of modules) {
    const args = [
      'build-exe', module.source + '.zig', '-target', 'wasm32-freestanding',
      '-mcpu=baseline+simd128' + module.cpu + (module.shared ? '+atomics+bulk_memory' : ''),
      '-O', 'ReleaseFast', '-fno-entry', '-rdynamic', '-fstrip', ...module.flags,
      '-femit-bin=' + join(temporary, module.name + '.wasm'),
      '--cache-dir', join(temporary, 'cache'), '--global-cache-dir', join(temporary, 'global'),
    ];
    const result = spawnSync(compiler, args, { cwd, stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('Zig WASM compilation failed for ' + module.name);
  }
  const helper = new WebAssembly.Module(readFileSync(join(temporary, 'qwen35-worker.wasm')));
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 32768, shared: true });
  const { exports } = new WebAssembly.Instance(helper, { env: { memory } });
  if (exports.__stack_pointer.value > 65536) throw new Error('Worker initialization exceeds its reserved page.');
  for (const { name } of modules) {
    writeFileSync(join(cwd, name + '.wasm'), includeLicense(readFileSync(join(temporary, name + '.wasm'))));
  }
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
