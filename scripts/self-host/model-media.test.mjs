import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import test from 'node:test';
import { mediaFiles, modelMedia } from './model-media.mjs';

const pin=mediaFiles.find(f=>f.key==='tokenizer');
const fixture=process.env.FRONTBASE_TEST_MODEL_MEDIA;

test('offline media is a closed catalog and never returns missing or corrupted content',async t=>{
    const dir=await mkdtemp(join(tmpdir(),'fb-bad-media-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    assert.equal(new Set(mediaFiles.map(f=>f.name)).size,mediaFiles.length);
    assert.equal(new Set(mediaFiles.map(f=>f.upstreamUrl)).size,mediaFiles.length);
    assert(mediaFiles.every(f=>/^[a-f0-9]{64}$/.test(f.sha256)&&f.bytes>0));
    await assert.rejects(modelMedia('relative'),/absolute/);
    await assert.rejects(modelMedia(dir,dir),/separate directories/);
    const media=await modelMedia(dir);
    const url=pin.upstreamUrl;
    for(const invalid of [url+'?changed=1','https://example.test/'+pin.name,'file:///some/local/file']){
        assert.equal((await media(invalid)).status,404);
    }
    assert.equal((await media(url,{method:'POST'})).status,404);
    assert.equal((await media(url)).status,503);
    const file=join(dir,pin.name);
    for(const bytes of [pin.bytes-1,pin.bytes]){
        await writeFile(file,Buffer.alloc(bytes));
        for(const init of [{},{method:'HEAD'},{headers:{Range:'bytes=0-3'}}]){
            const response=await media(url,init);
            assert.equal(response.status,503);
            assert.equal(response.body,null);
        }
    }
    await assert.rejects(media(url,{signal:AbortSignal.abort()}),{name:'AbortError'});
});

test('verified bytes, EOF ranges, cancellation and replacement are isolated', {skip:!fixture},async t=>{
    const dir=await mkdtemp(join(tmpdir(),'fb-test-media-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const file=join(dir,pin.name);
    await copyFile(resolve(fixture,pin.name),file);
    const media=await modelMedia(dir);
    const url=pin.upstreamUrl;
    const expected=await readFile(file);
    const head=await media(url,{method:'HEAD'});
    assert.equal(head.status,200);
    assert.equal(head.body,null);
    const range=value=>media(url,{headers:{Range:'bytes='+value}});
    const partial=await range((pin.bytes-4)+'-');
    assert.equal(partial.status,206);
    assert.deepEqual(Buffer.from(await partial.arrayBuffer()),expected.subarray(-4));
    for(const invalid of ['-2','4-1','0-1,8-9',pin.bytes+'-'])assert.equal((await range(invalid)).status,416);
    const [first,second]=await Promise.all([media(url),media(url)]);
    await first.body.cancel();
    assert.deepEqual(Buffer.from(await second.arrayBuffer()),expected);
    await writeFile(file,Buffer.alloc(pin.bytes));
    assert.equal((await range('0-3')).status,503);
});
