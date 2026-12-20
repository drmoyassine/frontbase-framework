// Secondary response audit. Keys and profiles are not supplied to the
// extraction function. The primary categories.csv never uses this file.
import {createInterface} from 'node:readline';
import {createReadStream,existsSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createGunzip} from 'node:zlib';
import {pathToFileURL} from 'node:url';
const path=name=>resolve(process.env.Q_LAB,name);
const {cases,signature}=await import(pathToFileURL(path('bank.mjs')));
const {answerOnly}=await import(pathToFileURL(resolve('scripts/research/frontagent-listing/second-pass.mjs')));
const index=new Map(cases.filter(t=>['direct','topic'].includes(t.category)).map(t=>[signature(t),t]));
const items=[],forms=new Map();
const partial=process.argv.includes('--partial');
for(const model of ['nano','mini','vision','qwen']){
    const f=path(model+'.jsonl');
    if(partial&&!existsSync(f)&&!existsSync(f+'.gz'))continue;
    const stream=existsSync(f)?createReadStream(f):createReadStream(f+'.gz').pipe(createGunzip());
    for await(const line of createInterface({input:stream,crlfDelay:Infinity})){
        if(!line)continue;
        const row=JSON.parse(line),t=index.get(row.sig);
        if(!t)continue;
        const r=row.rows[t.category==='topic'?1:0];
        const q=t.q??t.steps[1][0],text=r.text.toLowerCase();
        const [left,right]=q.includes('/')?q.match(/([a-z]+) \/ ([a-z]+)/).slice(1):q.split('"')[1].split(' ');
        const display=text.replace(new RegExp('\\b('+left+'|'+right+')\\b','g'),'X');
        const choice=answerOnly(r.text);
        if(!choice||![left,right].includes(choice)){
            const k=display.replace(/[*\x60"'“”‘’]/g,'').replace(/[.!]$/,'').trim();
            forms.set(k,1+(forms.get(k)??0));
        }
        items.push({model,category:t.category,q,text:r.text,choice,fact:t.fact,rival:t.rival});
    }
}
console.log([...forms.entries()].sort((a,b)=>b[1]-a[1]).map(([k,n])=>n+' '+k).join('\n'));

// Explore word-order variants found while inspecting the rejected forms.
// Neither this audit nor its additions change the frozen results or candidate.
function supplemental(s){
    const x=s.trim().toLowerCase().replace(/[*\x60"'“”‘’]/g,'').replace(/[.!]$/,'').trim();
    return /^the word ([a-z]+) is the (?:first|second|last) in [a-z]+ [a-z]+$/.exec(x)?.[1]
        ?? /^the word ([a-z]+) comes (?:before|after) the slash$/.exec(x)?.[1]
        ?? /^the word (?:first|last|second) in [a-z]+ [a-z]+ is ([a-z]+)$/.exec(x)?.[1]
        ?? /^the word ([a-z]+) comes (?:before|after) the slash in [a-z]+ \/ [a-z]+$/.exec(x)?.[1]??'';
}
const groups={};
for(const item of items){
    const m=item.model+'/'+item.category;
    const g=groups[m]??={n:0,primary:0,additional:0,rival:0,other:0,singleLetter:0,slashSingleLetter:0};
    const k=item.choice||supplemental(item.text);
    g.n++;
    if(/^[a-z]$/i.test(k)){
        g.singleLetter++;
        if(item.q.includes('/'))g.slashSingleLetter++;
    }
    g[k===item.fact?(item.choice?'primary':'additional'):k===item.rival?'rival':'other']++;
}
console.log(groups);
if(!partial&&process.argv.includes('--save'))writeFileSync(path('review.json'),JSON.stringify(groups,null,2)+'\n');
