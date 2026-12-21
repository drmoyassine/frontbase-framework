import assert from 'node:assert/strict';
import {checkMemory} from './bank.mjs';
import {dev,grade} from './f62-development.mjs';
import {validation} from './f62-validation.mjs';

// Score only visible text from the first attempt. No retries, no test labels
// in the request. Report guard refusals and literal routes separately.
export async function extraction(turn,bank){
    const rows=bank==='dev'?dev:bank==='validation'?validation:bank==='confirm'?(await import('./f62-confirm.mjs')).confirm():
        (await import('./f62-fresh.mjs')).fresh(bank);
    const counts={};
    for(const [i,c] of rows.entries()){
        checkMemory();
        const row=await turn(c.question,{generate:'extract'});
        const {report,text,ms,first,threads,context,prefix}=row;
        const generated=!!report.passes;
        const blocked=text.includes('couldn’t verify');
        const result=grade(c,text.trim());
        const raw=generated && typeof row.raw==='string' ? row.raw.trim() : undefined;
        const before=raw===undefined?undefined:grade(c,raw);
        if(generated)assert(raw?.length,'No raw response captured for '+c.question);
        if(c.category==='ambiguous'){
            result.exact=report.route==='clarify' && /which/i.test(text);
            result.normalized=result.exact;
        }
        assert.equal(report.offered,0,c.question);
        assert.equal(generated,c.category!=='ambiguous',c.question);
        if(generated)assert.equal(report.source,'field-v2',c.question);
        else assert.equal(report.route,'clarify',c.question);
        const group=counts[c.category]??={n:0,exact:0,wrong:0,blocked:0,generated:0,rawExact:0,rawWrong:0};
        group.rawExact+=Number(!!before?.exact);group.rawWrong+=Number(!!before?.wrong);
        group.n++;group.exact+=+result.exact;group.wrong+=+result.wrong;group.blocked+=+blocked;group.generated+=+generated;
        console.log('extract',JSON.stringify({bank,i,category:c.category,generated,blocked,ms,first,threads,context,prefix,raw,text,...result}));
    }
    for(const [type,summary] of Object.entries(counts))console.log('F62',bank,type,JSON.stringify(summary));
}
