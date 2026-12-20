// Only stock components registered in this build process. No HTTP, storage or project input.
import { writeFile } from 'node:fs/promises';
import { registerComponents, globalRegistry } from '../dist/registry/index.js';
import { reshapeRegistryDescriptor } from '../dist/registry/descriptor.js';

await registerComponents();
const descriptor = reshapeRegistryDescriptor(globalRegistry.exportForAgent());
if (!descriptor) throw new Error('Invalid built-in registry descriptor');
const output = new URL('../dist/registry/', import.meta.url);
await writeFile(new URL('builtins.js', output),
    `export const builtins = ${JSON.stringify(descriptor)};\n`);
await writeFile(new URL('builtins.d.ts', output),
    "export declare const builtins: import('./descriptor.js').RegistryDescriptor;\n");
