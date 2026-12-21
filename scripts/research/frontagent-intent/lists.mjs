// Isolated follow-up. The development and new samples stay separate.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {patch} from './bridge.mjs';
import {cases,fresh,signature} from './bank.mjs';

export function listIntent(query,parseRead,decision){
    if (query.length>110 || /[\r\n]/.test(query)) return;
    const original=query.toLowerCase().trim().replace(/[.?!]$/,'');
    const match=/^(list|show|show me|give me|display|fetch|pull up|can i see|i want to see|i would like to see|please show me|can you list|would you display|could you show|please list|please display|would you list|could you list) all of (my|our|the) ((?:(?:site|workspace|project) )?(?:pages|styles|themes|(?:edge |compute )?engines))$/.exec(original);
    if(!match)return;
    const normalized='List all '+match[2]+' '+match[3]+'.';
    const op=parseRead(normalized)?.name;
    if(!['styles_list','pages_list','list_engines'].includes(op))return;
    if(!decision?.can || decision.clarify || decision.blocked || decision.intent!==op)
        return {kind:'ask',reason:'conflicting-intent',text:'Which resource should I list?'};
    return {kind:'read',read:normalized,reason:'confirmed-list',name:op};
}

export function followup() {
    const prior=fresh.filter(t=>t.group==='read'&&/ all of /i.test(t.q));
    assert.equal(prior.length,25);
    const catalog=[['pages_list','pages'],['styles_list','styles'],['styles_list','themes'],['list_engines','edge engines'],['list_engines','compute engines']];
    const key=t=>t.q?.toLowerCase().replace(/[^a-z]/g,'');
    const used=new Set(cases.map(key));
    const extra=[];
    for(const lead of ['List','Show me','Display','Can I see','Please list','Would you list','Could you list','Fetch','Give me','Please display']){
        for(const pronoun of ['our','the'])for(const [name,noun] of catalog){
            const row={id:'list-control-'+extra.length,test:'A',action:'read',group:'read',key:name,
                q:lead+' all of '+pronoun+' '+noun+'.',scope:'all',args:{}};
            assert(!used.has(key(row)));
            used.add(key(row));
            extra.push(row);
        }
    }
    assert.equal(extra.length,100);
    return {prior,extra};
}

if(process.argv.includes('--prepare')){
    const dir=resolve(process.env.Q_LAB);
    mkdirSync(dir);
    const get=f=>readFileSync(new URL(f,import.meta.url),'utf8').replaceAll('\r','');
    const put=(file,data)=>writeFileSync(resolve(dir,file),data,{flag:'wx'});
    // The generated code lives in a new scratch directory. Verify the pinned
    // upstream strings before replacement. No changed file is used by the first run.
    for(const f of ['serial.py','start.mjs','score.mjs'])put(f,get(f));
    const select=patch(get('bridge.mjs'),'plan,window.parseDirect,question===true);','plan,window.parseDirect,question===true,advice?.decision);');
    put('bridge.mjs',select);
    let route=patch(get('intent.mjs'),'plan, parseRead, question=false)','plan, parseRead, question=false, decision)');
    const point='    const short=query.length';
    route=patch(route,point,'    const listing=('+listIntent.toString()+')(query,parseRead,decision);\n'+
        '    if(listing) return listing.kind==="read"&&!granted(listing.name)?'+
        '{kind:"deny",reason:"unavailable-action",text:"This tool is unavailable with the current permissions."}:listing;\n'+point);
    put('intent.mjs',route);
    const {prior,extra}=followup();
    put('bank.mjs','export const regression='+JSON.stringify(prior)+';\nexport const fresh='+JSON.stringify(extra)+';\n'+
        'export const cases=[...regression,...fresh];export const signature='+signature.toString()+';\n');
    put('freeze.mjs',patch(get('freeze.mjs'),'Object.keys(groups).length,8','Object.keys(groups).length,1'));
    put('report.mjs',get('report.mjs'));
}
