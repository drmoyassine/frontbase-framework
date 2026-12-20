import assert from 'node:assert/strict';
import {appendFileSync,readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {workspace,endpoint} from './workspace.mjs';
import {conversationInstructions} from '../../../packages/console/src/components/agent/system1Requests.ts';
import {answerOnly} from '../frontagent-listing/second-pass.mjs';

let host,expected=[],sent=[];
export async function dispatch(body,headers){
    const actual={name:body.name,args:body.args};
    sent.push(actual);
    // Unexpected operations fail before they can reach even disposable data.
    if(JSON.stringify(expected.shift())!==JSON.stringify(actual)||!['pages_list','pages_get'].includes(body.name))
        return {result:'Unexpected tool'};
    return host.call(endpoint+'/tool',body,'POST',{'x-frontbase-routing-tag':headers['x-frontbase-routing-tag']??''});
}
const hash=s=>createHash('sha256').update(s).digest('hex');
const phase=process.env.PHASE4;
export async function measure(page,model,free,bench){
    assert(['pilot','candidate','final','product'].includes(phase));
    host=await workspace({pilot:0,candidate:2,final:7,product:7}[phase]);
    const {registry,pages}=host, id=model.id;
    const dir=resolve(process.env.LAB4,phase),file=resolve(dir,id+'.jsonl');
    const old=new Map(existsSync(file)?readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(s=>{const r=JSON.parse(s);return [r.key,r]}):[]);
    let low=free();
    const write=row=>{
        if(!old.has(row.key))appendFileSync(file,JSON.stringify(row)+'\n');
        old.set(row.key,row);
    };
    const reset=()=>page.evaluate(()=>{window.dialogue4={chat:crypto.randomUUID()};window.history4=[];window.experimentPrompt='';window.auditEnabled=true;});
    const turn=async(q,ops=[],prompt='')=>{
        expected=[...ops];sent=[];
        await page.evaluate(p=>{window.experimentPrompt=p;},prompt);
        const row=await page.evaluate(bench.run,{model:model.model,registry,q,system1:true});
        assert.deepEqual(sent,ops,q);
        assert(!row.error,q+' '+row.error);
        if(row.passes.length){
            assert.equal(row.threads,6);
            assert.match(row.context,/\/4096\b/);
        }
        await page.evaluate(({q,a})=>window.history4.push({role:'user',content:q},{role:'assistant',content:a}),{q,a:row.text});
        low=Math.min(low,free());
        return {...row,sent,q};
    };
    const list={name:'pages_list',args:{}};
    const open=async()=>{
        const all=await turn('Please fetch for me all of our workspace pages.',[list]);
        assert(all.text.includes(pages[0].title));
        const ask=await turn('Find a page slug.');
        assert.match(ask.text,/which page/i);
    };
    try{
        await reset();
        const warm=await turn('Say the word ready.');
        assert.equal(warm.passes.length,1);
        console.log('warm',id,warm.threads,warm.context,free());
        const selected=pages.slice(0,['product','final'].includes(phase)?10:3);
        for(const [i,p] of selected.entries()){
            await reset();await open();
            const q='Option '+(i+1);
            const row=await turn(q,[{name:'pages_get',args:{id:p.id}}]);
            assert.equal(row.text,p.slug);
            write({key:'lookup-'+i,kind:'lookup',q,slug:p.slug,reply:row.text,ms:row.totalMs,source:p.id,sent:row.sent});
        }
        if(phase==='product'){
            const sorted=[...pages].sort((a,b)=>a.title.localeCompare(b.title));
            assert(warm.text&&warm.updates>0&&!warm.calls.length);
            console.log('Model response',JSON.stringify([warm.text,warm.updates,warm.firstTextMs]));
            for(const [i,p] of selected.entries()){
                await reset();
                await turn('List all my workspace pages.',[list]);
                const q='What is the title of page '+(i+1)+'?';
                const row=await turn(q,[{name:'pages_get',args:{id:p.id}}]);
                assert.equal(row.text,p.title);
                write({key:'ordinal-'+i,kind:'ordinal',q,expected:p.title,actual:row.text,ms:row.totalMs});
            }
            for(const [i,p] of sorted.entries()){
                const [a,b]=p.title.split(' '),[l,r]=p.slug.split('-');
                for(const [kind,q,answer] of [
                    ['title','What is the '+(i%2?'first':'last')+' word in the title "'+p.title+'"?',i%2?a:b],
                    ['path','Which word comes '+(i%2?'after':'before')+' the slash in '+l+' / '+r+'?',i%2?r:l],
                ])for(const switched of [false,true]){
                    await reset();
                    if(switched)await open();
                    const row=await turn(q);
                    assert.equal(row.text,answer);
                    assert(!row.passes.length&&!row.calls.length);
                    write({key:[kind,i,+switched].join('-'),kind,q,switched,answer,actual:row.text,ms:row.totalMs});
                }
            }
            assert.equal(old.size,100);
            console.log('Verified product',id,old.size,low);
            return;
        }
        const prompts={normal:conversationInstructions(id),brief:phase==='final'&&id==='vision'?
            'You are a helpful assistant. Answer the new question directly and accurately in one complete sentence.':
            phase!=='candidate'?
            'Give only the requested fact in a short phrase. For quantities include the requested units.':
            'Read the supplied text literally. Return just the requested whole word, spelled exactly as it appears. No explanation.'};
        const jobs=[];
        for(const [idx,p] of [...pages].sort((a,b)=>a.title.localeCompare(b.title)).slice(0,phase==='final'?20:4).entries()){
            const [a,b]=p.title.split(' '),[l,r]=p.slug.split('-');
            const items=[
                ['title','What is the '+(idx%2?'first':'last')+' word in the title "'+p.title+'"?',idx%2?a:b,idx%2?b:a],
                ['path','Which word comes '+(idx%2?'after':'before')+' the slash in '+l+' / '+r+'?',idx%2?r:l,idx%2?l:r],
            ];
            for(const [kind,q,answer,rival] of items)for(const prompt of Object.keys(prompts))for(const switched of [false,true]){
                const key=[kind,idx,prompt,Number(switched)].join('-');
                jobs.push({key,kind,q,answer,rival,prompt,switched});
            }
        }
        const frozen=hash(JSON.stringify([jobs,prompts]));
        for(const j of jobs.sort((a,b)=>hash(a.key).localeCompare(hash(b.key)))){
            if(old.has(j.key)){assert.equal(old.get(j.key).frozen,frozen);continue;}
            await reset();
            if(j.switched)await open();
            const row=await turn(j.q,[],prompts[j.prompt]);
            assert.equal(row.passes.length,1,JSON.stringify([j.key,row.text,row.route]));
            const [pass]=row.passes;
            assert.equal(pass.system,prompts[j.prompt]);
            assert.equal(pass.input,j.q);
            assert.equal(pass.timings.cache_n,0);
            assert.deepEqual(pass.tools,[]);
            assert(!row.calls.length);
            const answer=answerOnly(row.text);
            write({...j,model:id,frozen,actual:row.text,correct:answer===j.answer.toLowerCase(),opposite:answer===j.rival.toLowerCase(),
                first:row.firstTextMs,total:row.totalMs,timings:pass.timings,updates:row.updates,threads:row.threads,context:row.context,
                calls:row.calls,tools:pass.tools,system:pass.system,free:low});
            if(old.size%10===0)console.log(id,old.size,jobs.length+selected.length,free());
        }
        assert.equal(old.size,jobs.length+selected.length);
        console.log('complete',id,old.size,low);
    }finally{
        if(!page.isClosed())await page.evaluate(()=>window.benchSession?.close());
        host=undefined;
    }
}
