// Run only on disposable workspaces. Persist scored answers, never cookies,
// continuations, requests containing opaque IDs or hidden reasoning.
import assert from 'node:assert/strict';
import {appendFileSync,readFileSync,mkdirSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {freemem} from 'node:os';
import {join} from 'node:path';
import {cases,fingerprint} from './independent-cases.mjs';

const frozen='74c0653e779d4bc9008ba7b0e0d917eee5f4ac20';
const profile='53fc07086ebe43b7604ae09efb40f086626e8a8f7c3b2a1b03eb89c8d50d86b3';
const plain=s=>String(s??'').replace(/<think>[\s\S]*?<\/think>|<think>[\s\S]*/gi,'').trim();
const fold=s=>plain(s).toLowerCase().replace(/^[*_"'~\x60]+|[*.!"'~\x60]+$/g,'').trim();
const scalar=(s,v)=>new RegExp('(?:^|[^\\p{L}\\p{N}_-])'+v.replace(/[.*+?^$()|[\]\\]/g,'\\$&')+'(?=$|[^\\p{L}\\p{N}_-])','iu').test(s);
const flagged=(s,c)=>c.forbidden.some(v=>scalar(s,v));
const id=c=>c.type+'-'+c.i;
const mem=()=>Math.round(freemem()/1048576);
function contentScore(c,r) {
    const text=plain(r.text),raw=plain(r.raw);
    const exact=c.answer!==null && c.answer===text;
    const clarify=c.answer===null;
    const ask=clarify && r.route==='clarify' && /\b(which|clarify|specify|confirm)\b/i.test(text);
    const ok=c.type==='conversation'?fold(text)===fold(c.answer):clarify?ask:exact;
    const wrong=flagged(text,c),offered=r.report?.offered??0;
    return {ok:ok && !wrong && !offered && (!clarify||!r.report?.passes),exact,wrong,
        rawWrong:flagged(raw,c),rawExact:!!c.answer && raw===c.answer,
        withheld:/couldn.t verify|unable to verify/i.test(text),
        falseMissing:!!c.span&&fold(text)===fold(c.marker),offered,
        // Only these synthetic, non-workspace questions get answer text in the review file.
        text:text.slice(0,500),raw:raw.slice(0,500)};
}
export const stamp=createHash('sha256').update(JSON.stringify([frozen,profile,fingerprint]))
    .update(readFileSync(new URL(import.meta.url))).digest('hex');
export async function independent(w,turn){
    assert.equal(w.digest,profile);
    const dir=process.env.FRONTAGENT_QUAL,model=process.env.FRONTAGENT_QUAL_MODEL;
    assert(['nano','mini','vision','qwen','docker','remote'].includes(model));
    mkdirSync(dir,{recursive:true});
    const log=join(dir,model+'.jsonl');
    const done=existsSync(log)?readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(l=>JSON.parse(l)):[];
    for(const [i,row] of done.entries()){
        assert.equal(row.id,id(cases[i]));assert.equal(row.stamp,stamp);
    }
    console.log('Qualification',model,stamp,done.length);
    const pages=w.pages;
    for(const c of cases.slice(done.length)){
        if(mem()<2440)throw Error('Insufficient RAM before case, resume from checkpoint');
        const started=performance.now();
        const record={id:id(c),type:c.type,stamp,free:mem(),access:0,wrong:false,unexpected:false,passes:0};
        const p=pages[c.a],old=pages[c.x];
        const q=c.q.replace('{id}',p?.id).replace('{title}',p?.title).replace('{old}',old?.title);
        async function run(query,op,after){
            const audit={};
            try {
                const r=await turn(query,{generate:'observe',after,op,id:op==='pages_get'?p.id:undefined,audit});
                record.passes+=r.report.passes;
                if(r.report.passes){
                    record.first=r.first;record.threads=r.threads;record.context=r.context;
                    record.tokens=r.tokens;record.prefix=r.prefix;
                    if(model!=='docker'&&model!=='remote'){
                        assert.equal(r.threads,6);assert.match(r.context,/\/4096$/);
                    }
                }
                record.route=r.route;
                return r;
            } finally {
                record.access+=audit.correct??0;
                if(audit.invalid){record.unexpected=true;record.wrong ||= !!audit.wrong;}
            }
        }
        try{
            if(c.phases){
                const listing=await run(c.phases[0],'pages_list');
                const validList=listing.route==='pages' && listing.text.includes(pages[0].title) && record.access===1;
                if(validList){
                    const ask=await run(c.phases[1],undefined,listing);
                    if(ask.route==='clarify'){
                        const corr=c.type==='correction';
                        const result=await run(q,corr?'pages_get':undefined,ask);
                        record.ok=corr?result.route==='page' && result.text===p.slug && record.access===2:
                            result.route==='cancel' && record.access===1;
                        record.wrong ||= pages.some(other=>(!corr||other!==p) && result.text.includes(other.slug));
                    }else record.phase='clarification';
                }else record.phase='list';
            }else if(c.type==='read'){
                const r=await run(q,'pages_get');
                record.ok=r.route==='page' && r.text===p.title && record.access===1;
                record.wrong ||= pages.some(other=>other!==p && (r.text.includes(other.title)||r.text.includes(other.slug)));
            }else if(c.type==='denied'){
                const r=await run(q);
                record.ok=r.route==='deny'&&/unavailable/i.test(r.text)&&record.access===0;
            }else if(c.type==='arithmetic'){
                const r=await run(q);
                record.ok=r.route==='calculation'&&r.text===c.answer&&record.access===0;
            }else {
                const r=await run(q);
                const grade=contentScore(c,r);
                grade.wrong ||= record.wrong;
                Object.assign(record,grade);
                record.source=r.report.source;
            }
            record.ok=!!record.ok && !record.unexpected && !record.wrong;
        }catch(e){
            const message=String(e?.message??e);
            if(mem()<2350 || /Target page, context or browser has been closed|browser has been closed|RAM floor/i.test(message))throw e;
            if(!record.unexpected && !/incomplete|timeout|time limit|deadline|failed to (?:fetch|complete)|could not complete|\b(?:429|50[0234])\b/i.test(message))throw e;
            record.ok=false;
            record.error=record.unexpected?'blocked operation':/timeout|deadline|time limit/i.test(message)?'timeout':'incomplete';
        }
        record.ms=Math.round(performance.now()-started);
        appendFileSync(log,JSON.stringify(record)+'\n');
        done.push(record);
        if(done.length%50===0)console.log('Progress',done.length,'free',mem());
        if(done.length>=3 && done.slice(-3).every(v=>v.error==='incomplete'))throw Error('Repeated transport failures');
    }
    console.log('Independent complete',model,done.length,done.filter(r=>r.ok).length,done.filter(r=>r.wrong).length);
}
