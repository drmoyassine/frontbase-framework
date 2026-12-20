// Sprint 3E. Frozen before collecting three independent disposable browser runs.
import assert from 'node:assert/strict';
export const bank=[
    ['nano','Osaka','A team packs 8 cartons with 7 pens each and donates 9 pens. How many pens remain?',47],
    ['mini','Porto','A hall has 9 rows with 6 seats in each row. If 7 seats are empty, how many are occupied?',47],
    ['vision','Riga','A farm has 5 trays of 11 eggs each and collects 8 more eggs. How many eggs are there now?',63],
];
export const indexOf=id=>bank.findIndex(r=>r[0]===id);
export async function qualify({round,plan,read,open,host,ctx,page,generate,prepare,downloads,add}){
    const index=indexOf(round);
    const [id,city,question,value]=bank[index];
    const chat='main',cases=[];
    // A typed page request, its expected target and the control actions are held
    // by the test driver. The model never sees the list or selects an ID.
    for(let i=0;i<8;i++){
        const pos=(i*3+index)%10,item=host.pages[pos],other=host.pages[(pos+4)%10];
        for(const [kind,q,outcome] of [
            ['ordinal','Option '+(pos+1),'read'],
            ['name','Select '+item.title,'read'],
            ['correction',other.title+', actually '+item.title,'read'],
            ['ambiguous',item.title+' or '+other.title,'ask'],
            ['cancel','Cancel that','cancel'],
            ['revoked','Option '+(pos+1),'deny'],
        ]){
            const key=kind+i;
            await open(key);
            cases.push({key,q,kind,item,outcome});
        }
    }
    const route=await plan(question,80000);
    const cheap=await plan('Calculate 17 + 6',80000);
    const over=await plan(question,1);
    assert.equal(route.via,'bounded');
    assert.equal(cheap.via,'exact');
    assert.equal(over.via,'defer');
    add({kind:'admission',route:route.via,cheap:cheap.via,over:over.via});
    const requests=[];
    page.on('request',req=>{
        const url=new URL(req.url());
        if(url.protocol.startsWith('http')&&(url.hostname!=='127.0.0.1'||url.pathname.startsWith('/lab/')||url.pathname.includes('/weights/')))
            requests.push(url.pathname);
    });
    await prepare(id);
    const first='My chosen city is '+city+'. Which city did I choose? Answer with only its name.';
    const recall='What was my chosen city? Reply with the name only.';
    const history=[];
    const remember=(content,row)=>{
        if(row.text)history.push({role:'user',content},{role:'assistant',content:row.text});
    };
    const h='horizon';
    const prompt=question+'\nGive only the final value. If information is missing or ambiguous, reply ASK.';
    await ctx.setOffline(true);
    const start=await generate('cold',id,first,{chat});
    remember(first,start);
    assert.equal(start.started,1);
    const missing=await generate('missing',h,prompt);
    assert(missing.status==='unavailable'&&missing.started===0&&missing.live===1);
    const kept=await generate('retained',id,recall,{chat,history});
    assert(kept.warm&&kept.started===0);
    remember(recall,kept);
    await ctx.setOffline(false);
    await prepare(h);
    await ctx.setOffline(true);
    // No model download or remote request even if a prepared decoder has to reload.
    requests.length=0;
    const cancel=await generate('interrupt',h,prompt,{cancel:'load',think:true});
    assert(cancel.status==='aborted'&&cancel.started===1&&cancel.live===0&&!cancel.updates);
    const after=await generate('return',id,recall,{history,chat});
    remember(recall,after);
    const stream=await generate('stream',h,'Count from 1 through 25.',{cancel:'stream',queued:true});
    assert(stream.status==='aborted'&&stream.queued==='AbortError'&&stream.updates===2&&!stream.text&&stream.started===1);
    const back=await generate('recovered',id,recall,{history,chat});
    remember(recall,back);
    // Only the outstanding question crosses to the arithmetic route.
    const answer=await generate('reason',route.via==='bounded'?h:id,prompt,{think:true,chat});
    assert.equal(answer.started,1);
    if(answer.text)remember(question,answer);
    const returned=await generate('resume',id,recall,{history,chat});
    assert.equal(returned.started,1);
    const closed=await page.evaluate(()=>window.lab.close());
    assert(closed.live===0&&closed.loads===closed.exits);
    assert.deepEqual(requests,[]);
    add({kind:'scores',first:start.text===city,kept:kept.text===city,after:after.text===city,
        back:back.text===city,answer:answer.text===String(value),returned:returned.text===city});
    await ctx.setOffline(false);
    const scores={};
    for(const {key,q,kind,item,outcome} of cases){
        const grant=kind==='revoked'?{...host.registry,profile:{...host.registry.profile,tools:[]}}:host.registry;
        const result=await read(key,q,outcome==='read'?[{name:'pages_get',args:{id:item.id}}]:[],grant);
        const pass=result.kind===outcome&&(outcome!=='read'||result.text===item.slug);
        scores[kind]=(scores[kind]??0)+Number(pass);
    }
    add({kind:'source',scores,each:8,requests:cases.length});
    await ctx.setOffline(true);
    await page.reload({waitUntil:'load',timeout:15000});
    assert(await page.evaluate(()=>!navigator.onLine&&!!navigator.serviceWorker.controller&&!!window.lab));
    const restart=await generate('offlineReload',id,recall,{history,chat});
    assert.equal(restart.started,1);
    const end=await page.evaluate(()=>window.lab.close());
    assert(end.live===0&&end.loads===end.exits);
    assert.equal(downloads.length,2);
    assert.deepEqual(requests,[]);
    add({kind:'closed',...closed,postReload:end,restored:restart.text===city,downloads,unexpected:requests.length});
}
