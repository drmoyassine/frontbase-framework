// Sequential handoff for the lab. Raw browser measurements stay independent of
// native CPU timing. This small check actually sends four deferred user requests,
// then verifies prompt and runtime identity before returning the result to its owner.
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {byId} from './score.mjs';
import {checkShare} from './conservation.mjs';
import {pathToFileURL} from 'node:url';
const load=f=>import(pathToFileURL(resolve(process.env.SOURCE_ROOT??'.',f)));
const {integerArithmetic}=await load('packages/console/src/components/agent/system1Requests.ts');
const {verifyRelations}=await load('scripts/frontagent-selection-policy.mjs');
const digest=s=>createHash('sha256').update(s).digest('hex');
export function jobs(rows){
    const hash=digest(readFileSync(new URL('revised.mjs',import.meta.url),'utf8').replaceAll('\r',''));
    return ['nano','mini','vision','qwen'].map((model,i)=>{
        const items=rows.filter(r=>r.id===model&&r.revision===hash&&r.split==='screen'&&r.plan?.defer&&!r.error);
        const row=items.sort((a,b)=>a.case.localeCompare(b.case))[i];
        if(!row || row.sent?.length || row.calls.length || row.text || row.passes.length)throw Error('Expected an unexecuted handoff');
        const q=byId.get(row.case).q;
        const prompt=q+'\nReply with only the final integer, or UNKNOWN if a required fact is missing.';
        return {id:digest(row.sig+'\n'+prompt),source:'',split:'handoff',prompt};
    });
}
export function settle(work,outputs){
    const pending=new Map(work.map(t=>[t.id,t]));
    if(pending.size!==work.length || pending.size!==outputs.length)throw Error('Unexpected transfer count');
    const answers=new Map();
    for(const r of outputs){
        const t=pending.get(r.id);
        if(!t || r.id!==r.task.id || t.prompt!==r.task.prompt || r.task.split!=='handoff' || r.task.source!=='' ||
            !r.result.reason_deltas || r.result.stop!=='stop' || r.result.tokens>1024 || r.free<2550)throw Error('Invalid transfer');
        const q=t.prompt.split('\n')[0];
        answers.set(t.id,checkShare(q,r.result.answer,integerArithmetic,verifyRelations));
        pending.delete(t.id);
    }
    return answers;
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
    const dir=resolve(process.argv[2]);
    const read=name=>readFileSync(resolve(dir,name+'.jsonl'),'utf8').trim().split(/\r?\n/).map(JSON.parse);
    const tasks=jobs(read('turns'));
    if(process.argv.includes('--emit')){
        writeFileSync(resolve(dir,'transfer.tasks'),JSON.stringify(tasks),{flag:'wx'});
    }else{
        const rows=read('transfer');
        const answers=settle(tasks,rows.toReversed());
        for(const [id,r] of answers){
            const prompt=tasks.find(t=>t.id===id).prompt.split('\n')[0];
            const item=[...byId.values()].find(c=>c.q===prompt);
            console.log(item.id,r.check,r.answer===String(item.key)?'pass':'fail');
        }
    }
}
