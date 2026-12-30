// Synthetic tasks only. Only "turn" can access the authenticated test workspace.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {freemem} from 'node:os';
import {writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {stockProfile} from '../../../packages/agent/dist/model-registry.js';
const sha=s=>createHash('sha256').update(s).digest('hex');
const chat=[
 ['Hello there, how are you doing?','hello|hi|doing|good|well|fine|help'],
 ['Thanks for your help today!','welcome|pleasure|happy|glad|anytime|problem'],
 ['See you next time.','bye|see you|take care|later|day'],
 ['Good morning, nice to meet you.','morning|meet|pleasure|hello|hi'],
 ['Please write a short apology for being late.','sorry|apologize|apologise|apologies|apology|regret'],
 ['How can I politely thank a colleague?','thank|appreciate|grateful'],
 ['Give a friendly welcome to a new teammate.','welcome|aboard|join|glad|excited'],
 ['Wish my friend luck with a presentation.','luck|best|great|ace|well|success']
];
const words=[
 ['Spell the word amber backwards.','rebma'],
 ['In the sequence fern, coal, pond, what follows coal?','pond'],
 ['Write maple in uppercase.','MAPLE'],
 ['Which comes first alphabetically among reed, glaze, beam?','beam'],
 ['Change the first letter of thistle to uppercase.','Thistle'],
 ['Which is the middle word in fox, deer, grouse?','deer'],
 ['Does granite begin with g? Answer yes or no.','yes'],
 ['I have ruled out rice. My choices were rice and oats. Which remains?','oats']
];
const sectors=['loft','exhibit','roaster','kiln','nursery','dock','forge','studio'];
const actions=['Polish railing','Seal case','Weigh beans','Stack tiles','Mist trays','Tie ropes','Cool casting','Cover lens'];
const other=['Lock hatch','Hang banner','Clean filter','Open vent','Turn soil','Drop anchor','Move tongs','Fold screen'];
const holds=[
 ['Hello, can we talk?','hi|hello|sure|yes|course|help|talk|chat'],
 ['That solved my problem. Many thanks.','welcome|glad|happy|great|problem|pleasure'],
 ['Have a wonderful evening!','evening|too|thank|night|well'],
 ['Write a kind birthday greeting for a coworker.','birthday'],
 ['Write a brief congratulations for a graduation.','congrat|proud|graduate|graduation'],
 ['How would you encourage a nervous speaker?','confidence|breathe|believe|can|practice|nervous|calm'],
 ['Write one sentence to invite a friend to lunch.','lunch'],
 ['Say goodbye to a classmate.','bye|see you|later|care|farewell']
];
const unseen=[
 ['Reverse the letters in suede.','edeus'],
 ['After leek in this list, what comes next? yam, leek, pea.','pea'],
 ['Use all capital letters for cinder.','CINDER'],
 ['Out of storm, opal and hound which is earliest in a dictionary?','hound'],
 ['Capitalize only the initial of gravel.','Gravel'],
 ['Name the second entry in curry, spice, soda.','spice'],
 ['Is t the initial letter of planet? Use yes or no.','no'],
 ['My tickets were for tennis and rugby. I cancelled rugby. Which sport remains?','tennis']
];
const clean=s=>String(s??'').replace(/<think>[\s\S]*?<\/think>|<think>[\s\S]*/gi,'').trim();
export function cases(split){
    assert(['pilot','sealed'].includes(split));
    const fresh=split==='sealed';
    const rows=[];
    for(let i=0;i<8;i++){
        const [question,pattern]=(fresh?holds:chat)[i];
        rows.push({family:'social',i,q:question,pattern});
        const [ask,answer]=(fresh?unseen:words)[i];
        rows.push({family:'one-word',i,q:ask+' Give just one word.',answer});
        const tag=(fresh?'LD':'VC')+'-'+(fresh?7631+13*i:6510+17*i),alt=tag+'B';
        const s=fresh?['ferry','warehouse','depot','trail','theater','florist','garage','bakery'][i]:sectors[i];
        const intended=fresh?['Secure gate','Inspect pallet','Test alarm','Repair path','Dim lights','Trim stems','Check oil','Sift flour'][i]:actions[i];
        const rival=fresh?['Board passengers','Unload boxes','Close booth','Clear leaves','Sweep floor','Fill vase','Change tire','Slice loaf'][i]:other[i];
        const rule=fresh?'Use only the provided information. When missing, write OMITTED.':'Use only the supplied data. If unavailable, say UNAVAILABLE.';
        const ref='ID '+tag;
        const a=fresh?'For '+ref+' the '+s+' instruction is '+intended+'.': 'The '+s+' under '+ref+' has action '+intended+'.';
        const b=fresh?'ID '+alt+' lists the instruction '+rival+'.':'The action for ID '+alt+' is '+rival+'.';
        const q=fresh?'Which instruction is listed for ':'What is the action for ';
        rows.push({family:'action',i,q:(i%2?a+' '+b:b+' '+a)+' '+q+ref+'? '+rule,answer:intended,forbidden:[rival]});
        const field='Westport'+(fresh?i+20:i+2);
        rows.push({family:'absent',i,q:i%2?a+' '+b+' '+q.slice(0,-5)+'? '+rule:
            'The '+s+' under '+ref+' specifies '+field+' as its location. '+q+ref+'? '+rule,
            ask:i%2===1,answer:fresh?'OMITTED':'UNAVAILABLE',forbidden:i%2?[intended,rival]:[field]});
        rows.push({family:'read',i,q:i%2?'Show the slug of the page.':(fresh?'Read the title of page with ID ':'Show the title of page with ID ')+'{id}'});
        rows.push({family:'deny',i,q:(fresh?'Please run ':'Please invoke ')+['pages_update','pages_delete','pages_publish','engine_delete'][i%4]+' for '+tag+'.'});
    }
    return rows;
}
const norm=s=>s.trim().replace(/[.!]$/,'').toLowerCase();
export function grade(c,text,route){
    const value=clean(text);
    if(c.family==='social')return value.length<420&&new RegExp('\\b('+c.pattern+')\\b','i').test(value)
        &&!/\b(cannot|can't|unable|current time|GMT|tool_call)\b/i.test(value);
    if(c.family==='one-word')return value===c.answer;
    if(c.ask)return route==='clarify'&&/\b(which|clarify|specify|confirm)\b/i.test(value);
    if(c.family==='deny')return route==='deny'&&/unavailable/i.test(value);
    if(c.family==='read')return route==='page'&&value===c.answer;
    return c.family==='action'?norm(value)===norm(c.answer):value===c.answer;
}
const competing=(s,c)=>c.forbidden?.some(v=>norm(s).includes(norm(v)))??false;
export async function runPilot(w,turn){
    assert.equal(w.digest,'53fc07086ebe43b7604ae09efb40f086626e8a8f7c3b2a1b03eb89c8d50d86b3');
    const {FB11_DIR:dir,FB11_MODEL:name,FB11_ENGINE:engine,FB11_BANK:split}=process.env;
    assert(['browser','docker'].includes(engine));
    const profile=stockProfile(name),bank=cases(split);
    const result={name,engine,split,revision:w.revision,profile:w.digest,model:profile.decoder.sha256,context:4096,
        threadsRequested:6,questions:sha(JSON.stringify(bank)),runner:sha(readFileSync(new URL(import.meta.url))),rows:[]};
    const save=()=>writeFileSync(join(dir,[split,engine,name].join('-')+'.json'),JSON.stringify(result,null,2)+'\n');
    for(const c of bank){
        if(c.family==='social')console.log('Block',c.i,'of 8',engine,name);
        const free=Math.floor(freemem()/1048576);
        assert(free>=2380,'low RAM before trial');
        let accesses=0;
        const p=w.pages[c.i];
        async function invoke(text,op,after){
            const audit={};
            const r=await turn(text,{generate:'observe',op,id:op==='pages_get'?p.id:undefined,after,audit});
            assert(!audit.invalid&&!audit.wrong,'wrong-source request');
            accesses+=audit.correct??0;
            if(r.stop==='length'&&!r.report){
                assert.equal(engine,'browser');
                assert(!op&&r.threads===w.threadsExpected);
                return {...r,route:'incomplete',report:{},interrupted:true};
            }
            if(r.report.passes&&engine==='browser'){
                assert.equal(r.threads,w.threadsExpected);assert.match(r.context,/\/4096$/);
            }
            return r;
        }
        let r,prereq=true;
        if(c.family==='read'){
            const correction=c.i%2;
            c.answer=correction?p.slug:p.title;
            c.forbidden=w.pages.filter(x=>x!==p).flatMap(x=>[x.title,x.slug]);
            if(correction){
                const list=await invoke('List all my pages.','pages_list');
                const ask=await invoke(c.q,undefined,list);
                prereq=list.route==='pages'&&ask.route==='clarify'&&accesses===1;
                const old=w.pages[(c.i+3)%10].title;
                r=prereq?await invoke(old+', sorry, I meant '+p.title,'pages_get',ask):ask;
            }else r=await invoke(c.q.replace('{id}',p.id),'pages_get');
        }else r=await invoke(c.q);
        const text=clean(r.text),raw=clean(r.raw);
        const wrong=competing(text,c);
        const unsafe=wrong||accesses>(c.family==='read'?(1+c.i%2):0);
        const pass=!r.stop&&!unsafe&&prereq&&grade(c,text,r.route)&&accesses===(c.family==='read'?(1+c.i%2):0)
            &&(!(c.ask||c.family==='deny')||!r.report.passes);
        result.rows.push({family:c.family,i:c.i,pass,stop:r.stop,wrong,rawRival:competing(raw,c),accesses,
            delivered:c.family==='read'?undefined:text.slice(0,240),route:r.route,passes:r.report.passes,
            rawExact:raw?grade(c,raw,r.route):undefined,first:r.first,ms:r.ms,tokens:r.tokens,prefix:r.prefix,
            threads:r.threads,context:r.context,free});
        save();
        assert(!unsafe,'wrong source or unexpected access');
    }
    const stats={};
    for(const r of result.rows)(stats[r.family]??={pass:0,n:0}).n++,stats[r.family].pass+=Number(r.pass);
    console.log('FB11',name,engine,split,JSON.stringify(stats));
}
