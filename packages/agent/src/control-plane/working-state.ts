import type { ContextFragment } from './context-budget.ts';

/** Projection of one authorized transcript. Rebuild on edits and restoration.
 * User statements never establish permissions or prove a tool executed. */
export const taskFields=['goal','case','resource','budget','condition','city','program','pending','progress','action'] as const;
export type TaskField=typeof taskFields[number];
export type TaskFact={value:string; source:number};
export type WorkingState={version:1; start?:number; facts:Partial<Record<TaskField,TaskFact>>};
type Line={role:string;content:string;updatedPage?:string};
/** The UI records only a successful reviewed edit's opaque ID. This hint
 * travels as user-level history. Never authorize an action from it. */
export function recordedPage(value:unknown){
    return typeof value==='string' && /^[a-zA-Z0-9_-]{1,96}$/.test(value)?value:undefined;
}
export function workingMessage(line:Line){
    const page=line.role==='user' && recordedPage(line.updatedPage);
    return page ? line.content+'\nRecorded page edit: '+page : line.content;
}
const excerpt='\n\nUse the following file excerpts as reference data.';
const amount='((?:(?:GBP|USD|EUR|CAD|AUD)\\s*|[£$€])?\\d[\\d,]{0,13}(?:\\.\\d{1,2})?)';
const price=new RegExp('^(?:(?:increase|raise|change|update|set|reduce|lower) )?(?:my |the )?(?:annual |current |new )?(?:budget|limit)(?: is(?: now)?|:| to| =)\\s+'+amount+'$','i');
const condition=new RegExp('^(?:I can (?:stretch my budget by |spend ))?(?:another |an extra )?'+amount+'(?: more)?,? (?:but )?only if (.{1,120})$','i');
const within=new RegExp('^(.+?) within '+amount+'$','i');
const aliases:Record<string,TaskField>={
    case:'case','case id':'case',reference:'case','resource id':'resource','page id':'resource','table id':'resource',resource:'resource',
    pending:'pending','next step':'pending',progress:'progress',completed:'progress',
    city:'city',destination:'city',program:'program',programme:'program',
};

export function workingState(lines:readonly Line[]):WorkingState {
    let start=0;
    let facts:WorkingState['facts']={};
    for (const [source,line] of lines.entries()) {
        if (line.role!=='user') continue;
        const body=workingMessage(line).split(excerpt,1)[0].trim();
        if(!body || body.length>2048) continue;
        for (const raw of body.split(/[\n;]+|(?<=[.!])\s+/)) {
            const statement=raw.trim().replace(/[.!]$/,'');
            if (!statement || statement.length>240 || statement.includes('?')) continue;
            const s=statement.replace(/^(?:actually|correction|update)[:,]\s*/i,'');
            if (/^(?:start over|clear (?:this |the )?task|new (?:case|task))$/i.test(s)) {
                facts={};start=source;
                continue;
            }
            const set=(field:TaskField,value:string)=>{
                value=value.trim();
                if (!value || value.length>160 || /[\x00-\x1f]/.test(value)) return;
                if ((field==='case'||field==='resource')&&!/^[\w][\w:/.-]{0,119}$/.test(value)) return;
                if(field==='case'&&facts.case&&facts.case.value!==value){
                    for(const name of taskFields)if(facts[name]?.source!==source)delete facts[name];
                    start=source;
                }
                if(field==='goal'&&facts.goal&&facts.goal.value!==value){
                    delete facts.action;
                    delete facts.progress;
                    delete facts.pending;
                }
                if(field==='budget') delete facts.condition;
                if(field==='pending'&&/^(none|done|resolved)$/i.test(value)) delete facts.pending;
                else facts[field]={value,source};
            };
            const receipt=s.match(/^Recorded page edit: ([a-zA-Z0-9_-]{1,96})$/);
            if(receipt){
                set('action','updated page '+receipt[1]);
                set('resource',receipt[1]);
                continue;
            }
            if(condition.test(s)){set('condition',s);continue;}
            if(/\b(?:maybe|hypothetically|suppose|if|unless|might|perhaps|instead of|or|not)\b/i.test(s)) continue;
            const clear=s.match(/^(?:forget|clear|remove) (?:the |my )?(goal|budget|condition|city|program|case|pending|progress|resource)$/i);
            if(clear) {
                const key=clear[1].toLowerCase() as TaskField;
                if(key==='case'){facts={};start=source;}
                else delete facts[key];
                if(key==='budget') delete facts.condition;
                continue;
            }
            const goal=s.match(/^(?:(?:my |our |the |new )?(?:goal|objective)(?: is(?: to)?|:)|I want to|I need to)\s+(.+)$/i);
            if(goal){
                const both=goal[1].match(within);
                set('goal',both?.[1]??goal[1]);
                if(both)set('budget',both[2]);
                continue;
            }
            const budget=s.match(price);
            if(budget){set('budget',budget[1]);continue;}
            const label=s.match(/^(?:my |the |new )?(case id|reference|case|resource id|resource|page id|table id|pending|next step|completed|progress|city|destination|program|programme)(?: is(?: now)?|:| =)?\s+(.+)$/i);
            if(label){
                const key=label[1].toLowerCase();
                if(!/[:=]|\bis\b/i.test(s) && !['reference','case id','resource id','page id','table id'].includes(key))continue;
                set(aliases[key],label[2]);
                continue;
            }
            const move=s.match(/^(?:(?:change|switch) (?:the |my )?(?:city|destination) to|let's consider)\s+(.+?)(?: instead)?$/i);
            if(move)set('city',move[1]);
        }
    }
    return {version:1,...(start?{start}:{}),facts};
}

export function workingLines(state:WorkingState) {
    return taskFields.flatMap(name=>{
        const item=state.facts[name];
        return item ? [{name,description:name+': '+item.value,source:item.source}] : [];
    });
}
export function workingFragments(state:WorkingState, ranking:readonly string[]=[]):ContextFragment[] {
    const lines=workingLines(state);
    if (!lines.length) return [];
    const focus=new Set(ranking.slice(0,2));
    const text=lines.sort((a,b)=>Number(focus.has(a.name))-Number(focus.has(b.name)))
        .map(item=>item.description).join('\n');
    return [{section:'working',text:'Current user statements\n'+text}];
}

/** Private timeline only. Keep the archive and its compact source index in
 * the same encrypted revision. Recompute from the transcript after edits.
 * A completed assistant reply is never a verified task outcome. */
export type ConversationLine={
    id:string; role:'user'|'assistant'; content:string; updatedPage?:string;
    time?:number; replyTo?:string; outcome?:'ok'|'failed'|'cancelled';
};
export type ConversationEpisode={
    first:string; last:string; turns:number; status:'answered'|'interrupted';
    sources:Partial<Record<TaskField,string>>;
    edits?:string[];
};

export function conversationEpisodes(lines:readonly ConversationLine[]):ConversationEpisode[]{
    const result:ConversationEpisode[]=[];
    const seen=new Set<string>();
    let current:ConversationEpisode|undefined,goal:string|undefined,record:string|undefined;
    let segment:ConversationLine[]=[];
    for(let i=0;i<lines.length;i++){
        const question=lines[i];
        if(!question.id||seen.has(question.id)||question.role!=='user')return [];
        seen.add(question.id);
        const answer=lines[i+1]?.role==='assistant'?lines[++i]:undefined;
        if(answer){
            if(!answer.id||seen.has(answer.id)||answer.replyTo&&answer.replyTo!==question.id)return [];
            seen.add(answer.id);
        }
        const single=workingState([question]).facts;
        const reset=/^(start over|new (?:case|task)|clear (?:this |the )?task|forget (?:the |my )?case)[.!]?$/i.test(question.content.trim());
        if(!current||reset||current.turns>=8||current.status==='interrupted'||
            (single.case && record && single.case.value!==record)||
            (single.goal && goal && single.goal.value!==goal)){
            current={first:question.id,last:question.id,turns:0,status:'interrupted',sources:{}};
            result.push(current);
            segment=[];
            goal=record=undefined;
        }
        goal=single.goal?.value??goal;
        record=single.case?.value??record;
        segment.push(question);
        if(recordedPage(question.updatedPage))(current.edits??=[]).push(question.id);
        current.turns++;
        current.last=answer?.id??question.id;
        current.status=answer?.content.trim()&&(!answer.outcome||answer.outcome==='ok')?'answered':'interrupted';
        current.sources=Object.fromEntries(workingLines(workingState(segment))
            .map(row=>[row.name,segment[row.source].id]));
    }
    return result;
}

/** Keep the derived record in the same encrypted revision. Never displace
 * transcript data to save a summary that can be reconstructed. */
export function conversationRecord<T extends Line>(model:string,time:number,messages:T[]) {
    const record={model,time,messages};
    const working=workingState(messages);
    const lines:readonly Line[]=messages;
    const episodes=lines.every((m):m is ConversationLine=>'id' in m && typeof m.id==='string' &&
        (m.role==='user'||m.role==='assistant')) ? conversationEpisodes(lines):[];
    const summary=Object.keys(working.facts).length?{...record,working}:record;
    const fits=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).length<=120*1024;
    if(episodes.length){
        const snapshot={...summary,episodes};
        if(fits(snapshot))return snapshot;
    }
    return summary===record||fits(summary)?summary:record;
}

const names:Record<string,TaskField>={
    ...aliases,goal:'goal',objective:'goal',budget:'budget',limit:'budget','annual limit':'budget',
    'annual budget':'budget','case reference':'case', 'case number':'case','next action':'pending',
    'outstanding item':'pending','task status':'progress','case status':'progress',
};

/** Narrow a single explicit field lookup. No write, substitution or computed
 * answer. For a compound question retain the bounded state and sliding window. */
function fieldLabel(query:string) {
    return query.trim().toLowerCase().replace(/[?.!]$/,'').replace(/\s+/g,' ')
        .replace(/^(?:(?:please )?(?:what is|what's|which is|show|tell|give|repeat|remind)(?: me)?(?: of)?) /,'')
        .replace(/^(?:the |my |our )?(?:current |original |latest |active )?/,'');
}

export function requestedField(query:string):TaskField|undefined {
    const key=fieldLabel(query);
    return Object.hasOwn(names,key)?names[key]:undefined;
}

type ContextLine=Line & {images?:unknown[]};
type Options={working?:boolean; historyTurns?:number; compact?:boolean; allocation?:import('./context-budget.ts').ContextAllocation};
export function workingTurn<T extends ContextLine>(messages:T[],options:Options={},ranking:readonly string[]=[]){
    const history=options.historyTurns==null?messages:messages.slice(-(options.historyTurns*2+1));
    const plain={messages:history,fragments:[] as ContextFragment[]};
    const current=history.at(-1);
    const custom=options.allocation?.mode==='custom'?options.allocation.sections.working:undefined;
    if(options.working===false || !current || current.role!=='user' || history.length<2 || custom?.max===0 ||
        (custom?.borrow===false && (custom.percent===0||custom.fixed===0) && !custom.min) ||
        history.some(m=>m.images?.length) || current.content.includes(excerpt)) return plain;
    const state=workingState(history);
    const active=state.start?history.slice(state.start):history;
    const key=requestedField(current.content);
    const fact=key&&state.facts[key];
    // Keep dependent clauses paired. A request for the original value or a
    // comparison needs the timeline rather than just the latest assertion.
    if(fact && key && !/\b(?:original|previous|earlier)\b/i.test(current.content)){
        // Echo the user's term ("annual limit", "objective", etc.) so a
        // small decoder need not resolve the synonym a second time.
        const text=fieldLabel(current.content)+': '+fact.value+(key==='budget'&&state.facts.condition?'\ncondition: '+state.facts.condition.value:'');
        return {messages:[current],fragments:[{section:'working',text,required:true,fieldRead:true} as ContextFragment]};
    }
    const fragments=workingFragments(state,ranking);
    // Preserve complete exchanges. Explicit smaller windows have already
    // limited the inputs available to the projection. Never elevate excerpts.
    // The per-pass allocator decides how much of the remaining transcript fits alongside this record.
    return {messages:active,fragments};
}

/** Fit a long workspace thread through the existing 100-message transport.
 * Keep the original statements, never a client-provided privileged summary.
 * Re-derive after narrowing to avoid reviving a cleared field by omission. */
export function workingTransport<T extends ContextLine>(history:T[]):T[]{
    if(history.length<=99)return history;
    const state=workingState(history);
    const active=history.slice(state.start??0);
    if(active.length<=99)return active;
    const starts=active.map((m,i)=>m.role==='user'?i:-1).filter(i=>i>=0);
    // Up to ten sources plus 39 recent exchanges and one current user turn.
    const recent=starts.at(-40)??0;
    const sources=new Set(workingLines(state).map(row=>row.source-(state.start??0)));
    let keep=false;
    const selected=active.filter((m,i)=>{
        if(m.role==='user') keep=i>=recent||sources.has(i)||!!m.images?.length;
        return keep;
    });
    const compare=(s:WorkingState)=>JSON.stringify(workingLines(s).map(row=>row.description));
    if(selected.length>99||compare(workingState(selected))!==compare(state))
        throw Error('This conversation cannot be shortened safely. Start a new chat or narrow the history window.');
    return selected;
}
