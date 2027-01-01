// Node host only. Each transport reads one operator-selected directory of pinned files.
// Never resolve a path from an HTTP parameter, fetch a missing file, or serve
// the media directory as a public static root.
import { createHash } from 'node:crypto';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { Readable } from 'node:stream';
export { pinnedArtifacts as mediaFiles } from '../../packages/agent/dist/model-registry.js';
import { pinnedArtifacts as mediaFiles } from '../../packages/agent/dist/model-registry.js';

const stamp = stat => [stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join('/');
export async function verifyMediaFile(handle, pin, signal) {
    const before = await handle.stat({bigint:true});
    if (!before.isFile() || before.size !== BigInt(pin.bytes)) throw Error('Invalid size for '+pin.name);
    const digest = createHash('sha256');
    for await (const chunk of handle.createReadStream({start:0,autoClose:false,signal})) digest.update(chunk);
    if (digest.digest('hex') !== pin.sha256 || stamp(before)!==stamp(await handle.stat({bigint:true})))
        throw Error('Invalid digest for '+pin.name);
    return stamp(before);
}

// Mount trusted, read-only operator media. Revalidate replacements. HEAD and GET
// use separate handles so concurrent requests never share a stream position.
export async function modelMedia(directory, privateDirectory) {
    if (!isAbsolute(directory)) throw Error('Model media must use an absolute directory');
    const root = await realpath(directory);
    if (!(await lstat(root)).isDirectory()) throw Error('Model directory unavailable');
    if (privateDirectory) {
        // Compare directory identity as well as paths, including bind mounts.
        const a = await lstat(root,{bigint:true});
        const b = await lstat(await realpath(privateDirectory),{bigint:true});
        if (a.ino===b.ino && a.dev===b.dev) throw Error('Visitor and workspace media must use separate directories.');
    }
    const verified = new Map();
    return async (input, init) => {
        const req = new Request(input, init);
        const pin = mediaFiles.find(file => file.upstreamUrl === req.url);
        if (!pin || !pin.sha256 || !['GET','HEAD'].includes(req.method)) return new Response(null,{status:404});
        const path = join(root,pin.name);
        let handle;
        try {
            req.signal.throwIfAborted();
            const file = await lstat(path,{bigint:true});
            if (!file.isFile() || file.size !== BigInt(pin.bytes)) return new Response(null,{status:503});
            handle = await open(path,'r');
            const current = stamp(await handle.stat({bigint:true}));
            if (current !== stamp(file)) return new Response(null,{status:503});
            if (verified.get(pin.name)!==current)
                verified.set(pin.name,await verifyMediaFile(handle,pin,req.signal));
            const headers = new Headers({'Accept-Ranges':'bytes','Content-Type':'application/octet-stream',
                'Content-Length':String(pin.bytes),'ETag':'"'+pin.sha256+'"'});
            if (req.method==='HEAD') return new Response(null,{headers});
            let start=0, end=pin.bytes-1;
            const range=req.headers.get('Range');
            if (range!==null) {
                const parsed=/^bytes=(\d{1,10})-(\d{0,10})$/.exec(range);
                start=Number(parsed?.[1]);
                if (parsed?.[2]) end=Math.min(end,Number(parsed[2]));
                if (!parsed || start>end) return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+pin.bytes}});
                headers.set('Content-Range','bytes '+start+'-'+end+'/'+pin.bytes);
                headers.set('Content-Length',String(end-start+1));
            }
            const stream=handle.createReadStream({start,end,signal:req.signal,autoClose:true});
            handle=undefined;
            return new Response(Readable.toWeb(stream,{strategy:{highWaterMark:1}}),{status:range ? 206 : 200,headers});
        } catch {
            req.signal.throwIfAborted();
            return new Response(null,{status:503});
        } finally {
            await handle?.close();
        }
    };
}
