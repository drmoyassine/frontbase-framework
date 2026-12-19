// Chrome lab adapter. No code from this fixture is linked into the shipping app.
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {resolve} from 'node:path';
import {interpret} from './english.mjs';
const core=readFileSync(process.env.CLARIFIER??resolve(process.env.SOURCE_ROOT??'.','packages/agent/src/control-plane/clarification.ts'),'utf8');
const source=stripTypeScriptTypes(core).replace('export function createClarifier','function createClarifier');
// A restart test recreates the coordinator from the host's last committed checkpoint.
// Production stores must bind it to the same sign-in and high-water sequence.
export async function resume(page){
    await page.evaluate(()=>window.resumeClarifier());
}
export async function installCandidate(page,arm){
    const {refined}=await import('./refined.mjs');
    const parse=arm==='v1'?interpret:arm==='v2'?refined:(await import('./confirm.mjs')).confirmChoice;
    await page.evaluate('(()=>{'+source+'\nconst interpret='+interpret.toString()+';\nconst refined='+refined.toString()+';\nconst parse='+parse.toString()+
        ';\n('+install.toString()+')({createClarifier,parse,version:'+JSON.stringify(arm)+'})})()');
}
function install({createClarifier,parse,version}){
    let session=createClarifier();
    window.pending3B=()=>!!session.pending();
    window.routeRevoked=()=>{session=createClarifier(window.frame.sequence);};
    window.resumeClarifier=()=>{
        const saved=session.checkpoint();
        session=createClarifier(window.frame.sequence,saved?JSON.parse(JSON.stringify(saved)):undefined);
    };
    window.current=async(query,candidates,advice,registry,{tryWorkspaceRead,workspaceTurnConfig,signal})=>{
        const profile=registry.profile;
        const fallback=()=>window.previous(query,candidates,advice,registry);
        const allowed=()=>({
            scope:window.frame.scope,choices:window.frame.choices.map(o=>o.id),
            operations:candidates.filter(t=>registry.profile===profile&&registry.tools.includes(t)&&profile.tools.includes(t.name)&&
                ((t.name==='pages_get'&&t.write===false)||(t.name==='pages_update'&&t.write===true)))
                .map(t=>({key:t.name,write:t.write,fields:t.write?['title']:['title','slug']})),
        });
        const stop={kind:'deny',reason:'stale',text:'Access or context changed. Please start again.'};
        if(!profile||profile.systemPrompt!==registry.defaultPrompt||registry.liveSuffix||profile.skills.length||
            profile.loop?.toolGuidance||(profile.loop?.mode??'smart')!=='smart'||profile.loop?.maxModelPasses===1||
            profile.loop?.maxToolSteps===0||registry.devicePages)return stop;
        const direct=window.parseDirect?.(query);
        const request=['v9','v10'].includes(version)?query.replace(/^((?:(?:could|can|would) you )?(?:please )?)look up (?=(?:(?:my|the|a) )?(?:title|slug|page)\b)/i,'$1get '):query;
        let input=direct?.name==='pages_get'?{kind:'begin',key:direct.name,field:'title',ids:[direct.id]}:
            parse(request,window.frame.choices,session.pending(),advice);
        const open=session.pending()?.stage==='pending';
        const standalone=/^(?:who|what|where|when|why|how)\b[^?]+\?$/i.test(query.trim())&&
                !/\b(?:me|my|our|your|you|it|its|they|their|this|that|these|those|same|previous|other|ones?|which|options?|choices?|item|instead|latter|former|both|either|neither|such|current|record|field|target|chosen|selected|first|second|last|above|here|there|them|title|slug|id|pages?|workspace|site|list|read|open|edit|rename|create|change|remove|save|run|call|use|tool|style|engine|data|workflow)\b|[_;<>]/i.test(query);
        // Do not keep a live target across an independent question merely
        // because the question contains an ambiguous selection word.
        if(['v8','v9','v10'].includes(version)&&open&&standalone&&input.kind==='uncertain')input={kind:'replace'};
        const requestedField=/^what(?: is|'s) (?:its|the) (title|slug)\?$/i.exec(query.trim());
        if(['v8','v9','v10'].includes(version)&&open&&requestedField&&session.pending().key==='pages_get')
            input={kind:'answer',field:requestedField[1].toLowerCase()};
        const result=session.step(allowed(),window.frame.sequence,input,Date.now(),300000);
        if(result.kind==='stop')return stop;
        if(result.kind==='pass'){
            let plan=fallback();
            // A weak request for clarification can still be a complete question.
            // Keep references, mutations and workspace words on their original route.
            const vote=advice?.decision;
            if(['v7','v8','v9','v10'].includes(version)&&open&&input.kind==='replace'&&plan.kind==='smart'&&vote?.clarify&&
                vote.intent==='none'&&!vote.can&&vote.confidence>=.9&&(['v9','v10'].includes(version)||(vote.support<.15&&vote.ask<.5))&&
                advice.ranking?.length&&advice.ranking.every(r=>r.similarity<.25)&&
                standalone)
                plan={kind:'answer',reason:'no-matching-intent',direct:true,weakClarification:true};
            // A conceptual calendar question is independent of the device clock.
            // This trial can suppress a weak clock suggestion. It cannot grant, run
            // or unmask a tool. Live, relative and contextual requests stay on Smart.
            if(version==='v10'&&open&&standalone&&input.kind==='replace'&&plan.kind==='smart'&&
                vote?.intent==='local_date'&&vote.can&&vote.confidence<.7&&advice.ranking?.length&&
                advice.ranking.every(r=>r.similarity<.45)&&
                !/\b(now|today|tonight|tomorrow|yesterday|next|last|ago|since|until|from|time|date|clock|timezones?|current\w*|local|utc|gmt|right now)\b/i.test(query))
                plan={kind:'answer',reason:'no-matching-intent',direct:true,weakClock:true};
            // Retain the transcript in storage. For a fresh, tool-free question after
            // an abandoned choice, omit the old picker and question from this pass.
            if(['v4','v5','v6','v7','v8','v9','v10'].includes(version)&&open&&input.kind==='replace'&&plan.kind==='answer'&&plan.direct&&
                plan.reason==='no-matching-intent'&&/^(?:(?:never mind|forget that),?\s+)?(?:who|what|when|where|why|how)\b/i.test(query.trim()))
                return {...plan,newTopic:true,...(version==='v4'?{}:{factory:true}),...(version==='v6'?{sentence:true}:{}),...(['v7','v8','v9','v10'].includes(version)?{shortAnswer:true}:{}),...(['v9','v10'].includes(version)?{useUnits:true}:{}),...(version==='v10'?{brief:true}:{})};
            return plan;
        }
        if(result.kind==='read'){
            const value=await session.read(result,allowed,Date.now,signal,async(id,field)=>{
                if(field==='title')return tryWorkspaceRead('Get the title of page with ID '+id+'.',registry,signal);
                if(field!=='slug')return;
                const tools=workspaceTurnConfig(registry,[]).available.filter(t=>t.name==='pages_get'&&t.write===false);
                if(tools.length!==1)return;
                window.recordRead('pages_get',{id});
                const answer=JSON.parse(await tools[0].run({id},signal));
                if(answer?.success===true&&answer.data?.id===id&&typeof answer.data.slug==='string'&&
                    /^[a-z0-9-]{1,100}$/i.test(answer.data.slug))return answer.data.slug;
            });
            return value?{kind:'read',reason:'resolved',record:result.id,text:value}:stop;
        }
        if(result.kind==='review'){
            const review={name:result.key,args:{id:result.id,title:result.value}};
            const name=window.frame.choices.find(p=>p.id===result.id).name;
            return {kind:'review',reason:'review-required',review,text:'Review the proposed title for '+name+' before approving: '+result.value};
        }
        if(result.kind==='ask'){
            const labels=result.ids.map(id=>window.frame.choices.find(o=>o.id===id).name);
            return {kind:'ask',reason:result.need,text:{
                target:'Which page should I use? You can give its name, ID or position.',
                choose:'Which page do you mean, '+labels.join(' or ')+'?',
                field:'Do you want the title or the slug?',
                value:'What should the new title be?',
            }[result.need]};
        }
        return {kind:result.kind,reason:result.kind,text:{
            cancel:'Cancelled. No further action will run.',duplicate:'That turn was already handled.',
            orphan:'Which request would you like to make?',
        }[result.kind]};
    };
}
