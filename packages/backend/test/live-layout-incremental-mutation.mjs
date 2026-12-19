// In-memory mutants only. No shared source or compiled module is modified.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const target=new URL('../dist/api/live-layout-publication.js',import.meta.url);
const original=readFileSync(target,'utf8');
const faults=[
  ['receipt required','candidate && candidate.proof === proof','candidate'],
  ['receipt integrity','hint.checksum !== await receiptChecksum(id, proofs)','false'],
  ['locale scope','locales: validated.locales','locales: []'],
  ['site settings','configuration: validated.configuration','configuration: null'],
  ['column scope','institution: validated.institutionBindingColumns','institution: []'],
  ['digest check','await bytesHash(raw) !== digest','false'],
  ['stale pointer','stableStringify(current) !== stableStringify(expected)','false'],
  ['fallback','if (stored !== null) {','if (stored === null) return {...metadata,artifact:candidate.artifact}; if (stored !== null) {'],
  ['reuse exercised','const candidate = previous.get(page.pageId);','const candidate = undefined;'],
];
for(const [name,from,to] of faults){
  assert.equal(original.split(from).length-1,1,'unique mutation anchor '+name);
  const hook=`import {registerHooks} from 'node:module';registerHooks({load(url,context,next){
    const result=next(url,context);
    return url===${JSON.stringify(target.href)}?{...result,source:String(result.source).replace(${JSON.stringify(from)},${JSON.stringify(to)})}:result;
  }});`;
  const child=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(hook),
    fileURLToPath(new URL('./live-layout-incremental.mjs',import.meta.url))],{encoding:'utf8',timeout:60000});
  assert.ok(child.status===1 && /AssertionError/.test(child.stderr),'fault must fail behaviorally '+name+' '+child.stderr);
  console.log('caught',name);
}
assert.equal(readFileSync(target,'utf8'),original);
