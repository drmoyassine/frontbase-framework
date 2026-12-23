// Sprint 3E. Disposable origin and real browser operations, no external providers.
import assert from 'node:assert/strict';
import {writeFileSync,appendFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';
import {join} from 'node:path';
import {workspace,endpoint} from '../frontagent-workspace/workspace.mjs';
import {planner} from './plan.mjs';
import {quick} from './quick.mjs';
import {qualify,indexOf} from './qualify.mjs';
let host,expected=[],calls=[];
export async function dispatch(body,headers){
    const op={name:body.name,args:body.args};
    calls.push(op);
    if(JSON.stringify(expected.shift())!==JSON.stringify(op)||!['pages_list','pages_get'].includes(op.name))
        return {result:'Denied'};
    return host.call(endpoint+'/tool',body,'POST',{'x-frontbase-routing-tag':headers['x-frontbase-routing-tag']??''});
}
async function watch(browser,free){
    const cdp=await browser.newBrowserCDPSession();
    const child=spawn('python',['-B',fileURLToPath(new URL('meter.py',import.meta.url))],{windowsHide:true,stdio:['pipe','pipe','inherit']});
    const samples=[];
    let busy=false;
    createInterface({input:child.stdout}).on('line',line=>{
        const [count,rss,priv]=JSON.parse(line);
        samples.push({count,rss,priv,free:free()});
        busy=false;
    });
    const timer=setInterval(async()=>{
        if(busy)return;
        busy=true;
        try{
            const {processInfo}=await cdp.send('SystemInfo.getProcessInfo');
            child.stdin.write(JSON.stringify(processInfo.map(p=>p.id))+'\n');
        }catch{busy=false;}
    },100);
    return {samples,async close(){clearInterval(timer);await cdp.detach();child.stdin.end();}};
}

export async function run(browser,page,downloads,free){
    const round=process.env.ROUND;
    assert(['pilot','tune','quick','nano','mini','vision'].includes(round));
    const log=join(process.env.LAB4,round+'.jsonl');
    const add=row=>{appendFileSync(log,JSON.stringify(row)+'\n');console.log(JSON.stringify(row));};
    writeFileSync(log,'',{flag:'wx'});
    host=await workspace(indexOf(round)<0?11:13+indexOf(round));
    const m=await watch(browser,free),ctx=page.context();
    const generate=async(kind,id,q,opts={})=>{
        const row=await page.evaluate(x=>window.lab.run(x),{id,q,baseline:round==='pilot',...opts});
        add({kind,...row});
        if(row.status==='ok'||row.status==='incomplete')assert(row.context===4096&&row.threads===6);
        assert(row.live<=1&&row.peak===1&&row.late===0);
        return row;
    };
    const prepare=async id=>add({kind:'prepare',id,ms:await page.evaluate(x=>window.lab.prepare(x),id)});
    const plan=await planner(host.registry);
    const read=async(chat,q,allowed=[],registry=host.registry)=>{
        calls=[];expected=allowed.slice();
        const result=await page.evaluate(x=>window.lab.read(x),{chat,q,registry});
        assert.deepEqual(calls,allowed,q);
        return result;
    };
    const open=async chat=>{
        const list=await read(chat,'List all my workspace pages.',[{name:'pages_list',args:{}}]);
        assert(list.text.includes(host.pages[0].title));
        const ask=await read(chat,'Find a page slug.');
        assert(ask.cursor);
    };
    const say='Repeat exactly this code: JUNIPER';
    const task='A store has 7 bins with 9 books each. It sells 8 books. How many books are left?\nGive only the final value. If information is missing or ambiguous, reply ASK.';
    try{
        if(round==='quick')return await quick({ctx,page,add,generate,prepare,plan,downloads});
        if(indexOf(round)>=0)return await qualify({round,plan,read,open,host,ctx,page,generate,prepare,downloads,add});
        if(round!=='pilot'){
            const id='nano',chat='origin';
            const first='My chosen city is Lima. Which city did I choose? Answer with only its name.';
            const query='I unpack 6 boxes of 8 lamps each. I give away 7 lamps. How many lamps remain?';
            const route=await plan(query,80000);
            add({kind:'route',via:route.via});
            await prepare(id);
            await open(chat);
            await ctx.setOffline(true);
            const initial=await generate('cold',id,first,{chat});
            const history=[{role:'user',content:first}];
            if(initial.text)history.push({role:'assistant',content:initial.text});
            await generate('missing','horizon',query);
            await generate('retained',id,'What is the city I chose? Give just its name.',{history,chat});
            await ctx.setOffline(false);
            await prepare('horizon');
            await ctx.setOffline(true);
            await generate('interrupt','horizon',query,{cancel:'load'});
            await generate('return',id,first,{chat});
            await generate('stream','horizon','Count from 1 through 20.',{cancel:'stream',queued:true});
            if(route.via==='bounded')await generate('first','horizon',query+'\nGive only the final value. If information is missing or ambiguous, reply ASK.',{think:true});
            await generate('resume',id,'What was my chosen city? Reply with the name only.',{history,chat});
            await ctx.setOffline(false);
            const item=host.pages[4];
            const res=await read(chat,'Option 5',[{name:'pages_get',args:{id:item.id}}]);
            assert.equal(res.text,item.slug);
            add({kind:'lookup',correct:true});
            add({kind:'closed',...await page.evaluate(()=>window.lab.close()),downloads});
            return;
        }
        await prepare('nano');
        await ctx.setOffline(true);
        await generate('cold','nano',say);
        await generate('missing','horizon',task,{baseline:true});
        await generate('recover','nano',say);
        await ctx.setOffline(false);
        await prepare('horizon');
        await ctx.setOffline(true);
        await generate('interrupt','horizon',task,{cancel:'load'});
        await generate('return','nano',say);
        await generate('stream','horizon','Count from 1 through 20.',{cancel:'stream'});
        await generate('first','horizon',task,{think:true});
        await generate('resume','nano','What was my code? Reply with the code only.',{history:[{role:'user',content:say},{role:'assistant',content:'JUNIPER'}]});
        add({kind:'closed',...await page.evaluate(()=>window.lab.close()),downloads});
    }finally{
        await m.close();
        const {samples}=m;
        add({kind:'ram',n:samples.length,peakPrivate:Math.max(...samples.map(s=>s.priv)),peakRSS:Math.max(...samples.map(s=>s.rss)),low:Math.min(...samples.map(s=>s.free))});
    }
}
