// Create a new, verified set of pinned assets from operator-supplied media.
// Never download, write to the source directory, or replace an installation.
import { constants } from 'node:fs';
import { copyFile, mkdir, open, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { mediaFiles, verifyMediaFile } from './model-media.mjs';

const [out,...args] = process.argv.slice(2);
const inputs = new Map();
for (const arg of args) {
    const eq = arg.indexOf('=');
    const key = arg.slice(0,eq);
    if (eq<1 || !mediaFiles.some(f=>f.key===key) || inputs.has(key) || !arg.slice(eq+1))
        throw Error('Expected unique key=path arguments for '+mediaFiles.map(f=>f.key).join(', '));
    inputs.set(key,resolve(arg.slice(eq+1)));
}
if (!out || !inputs.has('encoder') || !inputs.has('tokenizer') ||
    !['nano','mini','vision','qwen'].some(key=>inputs.has(key)))
    throw Error('Supply a new directory, encoder=..., tokenizer=... and one or more decoder files.');
for(const id of ['vision','qwen'])
    if(inputs.has(id+'-projector')&&!inputs.has(id)) throw Error('Missing matching '+id+' decoder');
const target=resolve(out);
await mkdir(target,{mode:0o755});
// Only promote named assets after the entire set passes verification.
const staged=[];
try {
    for (const pin of mediaFiles) {
        if (!inputs.has(pin.key)) continue;
        const temp=join(target,'.staging-'+randomUUID());
        await copyFile(inputs.get(pin.key),temp,constants.COPYFILE_EXCL);
        staged.push({temp,pin});
        const handle=await open(temp,'r');
        try { await verifyMediaFile(handle,pin); }
        finally { await handle.close(); }
    }
    for (const {temp,pin} of staged) {
        await rename(temp,join(target,pin.name));
        console.log(pin.sha256,pin.name);
    }
} finally {
    for(const {temp} of staged) await rm(temp,{force:true});
}
console.log('Verified files:',inputs.size);
