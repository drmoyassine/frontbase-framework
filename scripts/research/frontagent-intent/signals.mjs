// Replay the existing 100 matched cases, never count profile repetitions as independent answers.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
const path=resolve(process.env.SOURCE_ROOT??'.','scripts/research/frontagent-qualification');
const {arithmetic}=await import(pathToFileURL(resolve(path,'math.mjs')));
const lines=f=>gunzipSync(readFileSync(resolve(path,f+'.jsonl.gz'))).toString().trim().split('\n').map(s=>JSON.parse(s));
const answers=new Map(lines('bounded').map(r=>[r.id,r]));
const models=['nano','mini','vision','qwen'];
let decisions;
for(const model of models) {
    const records=lines(model).filter(r=>/^[AB]\//.test(r.sig));
    const n=records.flatMap(r=>r.rows).filter(r=>r.decision).length;
    const byId=new Map(records.map(r=>[r.sig,r.rows[0]]));
    const trial=arithmetic.map(t=>{
        const row=byId.get('A/'+t.id), {task,result}=answers.get(t.id);
        assert.equal(task.prompt.split('\n')[0],t.q);
        assert(row.decision && row.plan?.defer);
        const {clarify,blocked,complexity,confidence,intent}=row.decision;
        return {id:t.id,q:t.q,answer:result.answer,expected:String(t.key),clarify,blocked,complexity,confidence,intent};
    });
    if(decisions)assert.deepEqual(trial,decisions);
    decisions=trial;
    if(!process.argv.includes('--json'))console.log(model,n,'of',records.flatMap(r=>r.rows).length);
}
if(process.argv.includes('--json'))console.log(JSON.stringify(decisions));
else for(const [k,f] of Object.entries({all:r=>true,scalar:r=>/^\d+$/.test(r.answer)})){
    const runs=decisions.filter(f);
    for(const field of ['clarify','blocked','complexity','intent']){
        for(const [v,s] of Object.entries(Object.groupBy(runs,r=>r[field])))
            console.log(k,field,v,s.length,'correct',s.filter(r=>r.answer===r.expected).length);
    }
}
