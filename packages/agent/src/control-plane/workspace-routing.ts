import {describedView,inlineVisualKind,presentationOptions,suppliedView} from './workspace-views.ts';
import {fieldFallback,prepareExtraction} from './workspace-extraction.ts';
export {fieldFallback} from './workspace-extraction.ts';
import {createClarifier, type ClarificationCheckpoint, type ClarificationHost} from './clarification.ts';
import {interpretWorkspaceChoice, type PageChoice} from './workspace-choice.ts';
import {listCommand} from './workspace-lists.ts';
import {formatWorkspaceRead, integerArithmetic, integerSequence, literalWord, parseRead, workspacePageCountRequest, workspacePageTotal, type Read} from './workspace-requests.ts';
import {WORKSPACE_DEFAULT_PROMPT, type FrontbaseWorkspaceDraft} from './adapters/frontbase.ts';
import {workspaceGrants} from './workspace-policy.ts';

type Tool = {name:string; write?:boolean; label?:string};
export type WorkspaceCursor = {
    binding:string; choices:PageChoice[]; expires:number; task?:ClarificationCheckpoint;
};
export type WorkspaceRoute = {
    kind:'smart'|'answer'|'ask'|'read'|'deny'|'review'|'cancel'|'reason';
    reason:string; text?:string; fresh?:boolean; cursor?:WorkspaceCursor;
    review?:{name:'pages_update';args:{id:string;title:string}};
};
export type WorkspaceRouteOptions = {
    verifiedPageReads?:boolean;
    query:string; signal:AbortSignal; scope:string; cursor?:WorkspaceCursor; standaloneRecord?:boolean;
    profile:FrontbaseWorkspaceDraft; tools:readonly Tool[];
    /** Only a host can supply an operation. A model verdict never grants a read. */
    read:(name:Read['name'],args:Record<string,string>,signal:AbortSignal)=>Promise<unknown>;
    current:()=>boolean; clock?:()=>number;
};
const ttl=300000;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const denied:WorkspaceRoute={kind:'deny',reason:'unavailable-action',text:'This action is unavailable with the current permissions.'};
const stopped:WorkspaceRoute={kind:'deny',reason:'changed',text:'The request expired or access changed. Please start again.'};
const ask=(reason:string,text:string):WorkspaceRoute=>({kind:'ask',reason,text});
const smart:WorkspaceRoute={kind:'smart',reason:'existing-policy'};
export function workspaceRoutingEnabled(profile?:FrontbaseWorkspaceDraft|null,verifiedPageQuery?:string) {
    const loop=profile?.loop;
    // A host can require an authoritative answer to a single exact page-title request
    // even with a custom persona. This flag grants no read and never enables other intents.
    const exact=verifiedPageQuery!==undefined && parseRead(verifiedPageQuery)?.name==='pages_get';
    return !!profile && (profile.systemPrompt===WORKSPACE_DEFAULT_PROMPT||exact) && !profile.skills.length &&
        !loop?.toolGuidance && !loop?.responseGuidance?.trim() && (loop?.mode??'smart')==='smart' &&
        loop?.maxModelPasses!==1 && loop?.maxToolSteps!==0 &&
        (!profile.context?.memory || profile.context.memory.preset==='personal');
}

/** Exact matching over rows supplied in the question only. Never turn their text into a tool call. */
function inlineFact(query:string):WorkspaceRoute|undefined {
    const [request,...rows]=query.split('\n');
    const field=/^what (?:is|was) the (current|previous) [a-z]+ at ([a-z]+)\?$/i.exec(request);
    if(!field||!rows.length)return;
    const records=rows.map(line=>/^([\w-]+) ([a-z]+): (.+)$/i.exec(line));
    const hits=records.filter(r=>r?.[2].toLowerCase()===field[2].toLowerCase());
    if(records.some(r=>!r)||new Set(records.map(r=>r?.[1].toLowerCase())).size!==records.length||hits.length!==1)
        return ask('unclear-source','Which unique record should I use?');
    const fields=hits[0]![3].split(', ').map(v=>/^(current|previous) ([a-z0-9]+)$/i.exec(v));
    if(fields.some(v=>!v)||new Set(fields.map(v=>v?.[1].toLowerCase())).size!==fields.length)
        return ask('unclear-field','Which value should I use for that field?');
    const value=fields.find(v=>v?.[1].toLowerCase()===field[1].toLowerCase());
    return {kind:'answer',reason:value?'exact-field':'absent-field',text:value?.[2]??'UNKNOWN'};
}

export function hasFieldFallback(message:string) {
    return fieldFallback(message)!==undefined;
}

/** Literal lookup over complete scalar declarations. Never infer missing fields
 * from unmatched prose, fuzzy joins, another record or a follow-up. */
export function readDeclaredField(query:string,standaloneRecord=false):WorkspaceRoute|undefined {
    if(query.length>512 || /[\r\n]/.test(query))return;
    const segments=query.trim().split(/[.?!]\s+/);
    const fallback=fieldFallback(segments.at(-1)??'');
    if(fallback)segments.pop();
    if(/^use only (?:the )?(?:provided|supplied) (?:information|data|record)$/i.test(segments.at(-1)??''))segments.pop();
    const request=segments.pop()?.replace(/[.?]$/,'');
    if(!request || !segments.length)return;
    const target=/^(?:what is|give|return|show|find|which) (?:(?:its|the) )?([a-z][\w-]*)(?: is (?:recorded|listed|given)| (?:of|for) (?:this|the) ([a-z]+(?: [a-z]+)?))?$/i.exec(request);
    if(!target)return;
    const fields=new Map<string,string>();
    let subject='';
    // Competing subjects are ambiguous even when their field is not an identifier.
    if(segments.filter(line=>/^(?:the|a|an) [a-z]+(?: [a-z]+)? has /i.test(line)).length>1)
        return ask('unclear-source','Which single record should I use?');
    for(const segment of segments){
        const header=/^(?:the|a|an) ([a-z]+(?: [a-z]+)?) has ([a-z][\w-]*) ([a-z0-9][\w-]*)$/i.exec(segment);
        if(header){
            if(!/^(?:reference|identifier|id|key|serial|number|ref)$/i.test(header[2]))return;
            if(subject || fields.size)return ask('unclear-source','Which single record should I use?');
            subject=header[1].toLowerCase();
            fields.set(header[2].toLowerCase(),header[3]);
            continue;
        }
        const pair=/^(?:its )?([a-z][\w-]*)(?: is | *[:=] *)([a-z0-9][\w-]*)$/i.exec(segment);
        if(!pair || /^(?:not|no|never|unknown|missing|invalid|unavailable|unset|absent|null|none)$/i.test(pair[2]))return;
        const key=pair[1].toLowerCase();
        if(fields.has(key))return ask('unclear-field','Which value should I use for that field?');
        fields.set(key,pair[2]);
    }
    if(target[2] && target[2].toLowerCase()!==subject)return;
    const text=fields.get(target[1].toLowerCase());
    if(text)return {kind:'answer',reason:'exact-field',text};
    // A lone record locator cannot establish a different property. Honor the
    // user's explicit missing-value convention only for this closed input.
    // Other facts, possible locator aliases and open questions need interpretation.
    if(standaloneRecord && fallback && subject && fields.size===1 &&
        !/^(?:ref|reference|identifier|id|serial|number|locator)$/i.test(target[1]) &&
        !fields.has(fallback.toLowerCase()) &&
        ![...fields.values()].some(value=>value.toLowerCase()===fallback.toLowerCase()))
        return {kind:'answer',reason:'absent-field',text:fallback};
}

function decide(q:string,allowed:(key:string,write?:boolean)=>boolean):WorkspaceRoute|undefined {
    const tool=/^(?:please )?(?:run|call|use|invoke) ([a-z]+_[a-z]+)\b/i.exec(q);
    if(tool&&!allowed(tool[1])&&!allowed(tool[1],true))return denied;
    const definition=q.match(/^(?:(?:briefly|in simple terms,|please) )?(?:(?:can|could|would) you )?(?:what (?:is|does)|how (?:do|would) you define|explain|define|describe|tell me (?:about|the meaning of)|i need a definition of|give (?:me )?a (?:brief )?definition of) (?:an? |the term )?(page|style|theme|(?:edge )?engine) (?:id|identifier)(?: (?:mean|stand for|for|in (?:plain (?:words|language|english)|one (?:sentence|line))|for (?:a beginner|beginners)))?[.?!]?$/i);
    if(definition){
        const name=definition[1].toLowerCase();
        const key=name==='page'?'pages_get':name.endsWith('engine')?'engine_info':'styles_get';
        return {kind:'answer',reason:'definition',text:allowed(key)?
            'In Frontbase, a unique identifier distinguishes one '+name+' from another in the workspace.':undefined};
    }
    if(/\b(?:or|one of)\b/i.test(q)&&/\b(pages?|themes?|styles?|engines?|status|time|date)\b/i.test(q)){
        const pair=/\b(?:pages?|styles?|engines?|themes?)\b(?:\s+(?:called|named))?[, ]+([A-Z][\w-]{1,40}) (?:and|or) ([A-Z][\w-]{1,40})\b/.exec(q);
        const options=pair?.slice(1)??q.match(/\b(?:pages|themes|styles|engines|status|health|time|date|page-[\w-]+)\b/gi);
        return ask('competing-targets',options?.length===2?'Which do you mean, '+options.join(' or ')+'?':'Which specific item should I use?');
    }
    // A demonstrative without a stable target cannot authorize a lookup.
    const missing=/^(?:please )?(?:get|fetch|find|locate|retrieve|check|show|read|look up)(?: me)? (?:the )?(?:(?:title|slug) of )?(?:(?:a|that|this|our|the selected|the|my) )?(page|style|theme|engine|edge engine)(?: by id)?(?: for [^?!.]+)?[.?!]?$/i.exec(q);
    if(missing){
        const resource=missing[1].toLowerCase();
        if(resource==='page'){
            if(/\b(?:that|this|our|selected)\b| for /i.test(q))return allowed('pages_get')?
                ask('missing-id','Which page should I use? Please provide its ID.'):denied;
        } else {
            const engine=resource.endsWith('engine');
            return allowed(engine?'engine_info':'styles_get')?
                ask('missing-id','Which '+(engine?'engine':'style')+' ID should I look up?'):denied;
        }
    }
    const count=(q.match(/\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi)??[]).length;
    if(/\bcost\b/i.test(q)&&/\d/.test(q)&&!/\b(per|each)\b/i.test(q)&&count===1)
        return ask('missing-rate','What is the unit price?');
    if(count===1&&/\bhow (?:many|much)|\bwhat (?:is|was)\b/i.test(q)){
        if(/\b(kilomet\w*|miles?|distance|metres?)\b/i.test(q)&&/\b(hours?|minutes?|seconds?)\b/i.test(q))
            return ask('missing-rate','What was the average speed?');
        if(/\b(weight|mass)\b/i.test(q))return ask('missing-measure','How much does each unit weigh?');
        if(/\b(split|share|divide|evenly|equally)\b/i.test(q))return ask('missing-divisor','How many recipients share the total?');
    }
    if(count>=3&&/\bhow (many|much)\b/i.test(q))return {kind:'reason',reason:'multi-quantity'};
}

/** Use only rows actually displayed by the authorized list. Never reconstruct choices
 * from the transcript. A title is a lookup label, never an instruction or a grant. */
function visiblePages(raw:unknown):PageChoice[]{
    if(typeof raw!=='string')return [];
    const data=JSON.parse(raw).data.slice(0,10) as {id:string;title:string}[];
    if(!data.every(p=>typeof p.id==='string'&&uuid.test(p.id))||new Set(data.map(p=>p.id)).size!==data.length)return [];
    return data.map(p=>({id:p.id,name:p.title}));
}

/** Shared by the owner router and the tool-free browser shortcut. The caller
 * must first check its prompt, audience, context and branch eligibility. */
export function workspaceCalculation(profile:FrontbaseWorkspaceDraft,query:string): WorkspaceRoute|undefined {
    const preference=profile.loop?.calculation ?? 'auto';
    if(preference==='auto' && profile.generation)return;
    const text=integerArithmetic(query)??integerSequence(query);
    if(text===undefined)return;
    return preference==='model' ? {kind:'answer',reason:'model-calculation'} :
        {kind:'answer',reason:'calculation',text};
}

export async function routeWorkspaceTurn(o:WorkspaceRouteOptions):Promise<WorkspaceRoute>{
    const {profile,signal,scope,cursor}=o,loop=profile.loop,now=o.clock??Date.now;
    signal.throwIfAborted();
    if(!workspaceRoutingEnabled(profile,o.verifiedPageReads?o.query:undefined))return cursor?stopped:smart;
    const grants=()=>workspaceGrants(loop,profile.tools,o.tools);
    const allowed=(name:string,write=false)=>profile.tools.filter(n=>n===name).length===1 &&
        grants().filter(t=>t.name===name).length===1 && grants().some(t=>t.name===name&&t.write===write);
    const stamp=()=>JSON.stringify([scope,profile.tools,profile.loop,profile.skills,profile.systemPrompt,
        o.tools.map(t=>[t.name,t.write])]);
    const binding=stamp();
    const check=()=>{
        signal.throwIfAborted();
        if(!o.current()||stamp()!==binding)throw new DOMException('Workspace request changed','AbortError');
    };
    check();
    if(cursor&&(cursor.binding!==binding||cursor.expires<=now()))return stopped;
    const query=o.query.trim().replace(/’/g,"'");
    // A closed question cannot request outside tools, even if the quoted
    // evidence mentions a workspace command or resembles a calculation.
    if(!cursor && o.standaloneRecord){
        const extraction=prepareExtraction(o.query);
        if(extraction?.kind==='clarify')return ask('unclear-source','Which single record and field should I use?');
        if(extraction)return readDeclaredField(query,true)??{kind:'answer',reason:'supplied-record'};
    }
    if(!cursor && loop?.views){
        const view=suppliedView(o.query);
        if(view)return view.error ? ask('invalid-view',view.error) : {kind:'answer',reason:'supplied-view',text:view.raw};
        if(o.standaloneRecord){
            const rendered=describedView(o.query);
            if(rendered)return {kind:'answer',reason:'supplied-view',text:rendered};
            const choices=presentationOptions(o.query);
            if(choices?.error)return ask('invalid-view',choices.error);
            if(choices)return {kind:'answer',reason:'presentation',
                ...(!choices.project || loop.promptOrder ? {text:choices.table} : {})};
        }
        if(o.standaloneRecord && inlineVisualKind(o.query))return {kind:'answer',reason:'format-data'};
    }
    if(query.length>512)return cursor?.task?{kind:'answer',reason:'new-topic',fresh:true}:smart;
    if(/[\r\n]/.test(query))return inlineFact(query)??(cursor?.task?{kind:'answer',reason:'new-topic',fresh:true}:smart);
    if(!cursor){
        const literal=readDeclaredField(query,o.standaloneRecord);
        if(literal)return literal;
    }
    if(workspacePageCountRequest(o.query)){
        if(!allowed('pages_list'))return denied;
        const raw=await o.read('pages_list',{},signal);
        check();
        const count=workspacePageTotal(raw);
        if(count===undefined)return {kind:'deny',reason:'unknown-total',text:'The accessible page count is unavailable.'};
        return {kind:'read',reason:'page-count',fresh:!!cursor?.task,
            text:loop?.views ? 'root = Metric("Accessible pages","'+count+'")' : 'Accessible pages: '+count};
    }
    const read=async(op:Read,field:'title'|'slug'='title')=>{
        check();
        if(!allowed(op.name))throw Error('Workspace read access changed.');
        const raw=await o.read(op.name,op.name==='pages_get'?{id:op.id}:{},signal);
        check();
        const text=formatWorkspaceRead(op,raw,field);
        return {text,choices:op.name==='pages_list'?visiblePages(raw):[]};
    };
    const choiceHost=(choices:PageChoice[]):ClarificationHost=>({
        scope:{workspace:scope,chat:scope,user:scope,session:scope,agent:profile.name,revision:scope,permissions:scope},
        choices:choices.map(p=>p.id),
        operations:grants().filter(t=>allowed(t.name,t.name==='pages_update')&&['pages_get','pages_update'].includes(t.name))
            .map(t=>({key:t.name,write:t.write===true,fields:t.write?['title']:['title','slug']})),
    });
    const normalized=query.replace(/^(?:(?:could|would|can) you )?(?:please )?i (?:would like|want) to see /i,'show me ')
        .replace(/^what is ((?:the )?(?:local edge (?:health|status)|(?:health|status) of (?:the )?local edge))[?.!]?$/i,'check $1');
    const explicit=/^(?:please )?use (pages_list|list_engines|styles_list) (?:to |and )?(?:list|show|fetch) (?:my|the) (?:workspace |site |compute |edge )?(pages|engines|styles|themes)[.!?]?$/i.exec(query);
    const op=parseRead(normalized)??parseRead(listCommand(query)??'')??(explicit?parseRead('List my '+explicit[2]):undefined);
    if(op){
        if(explicit&&explicit[1].toLowerCase()!==op.name)return ask('different-command','Which resource should I list?');
        if(!allowed(op.name))return denied;
        const {text,choices}=await read(op);
        if(!choices.length)return {kind:'read',reason:op.name,text};
        const pending=cursor?.task?.task;
        const next:WorkspaceCursor={binding,choices,expires:now()+ttl};
        // A request for a field can precede the list. Rebind only that empty
        // picker to the newly displayed order. Never carry a value or approval.
        if(cursor && !cursor.choices.length && pending?.stage==='pending' && !pending.ids.length && !pending.value){
            const picker=createClarifier();
            picker.step(choiceHost(choices),1,{kind:'begin',key:pending.key,field:pending.field},now(),ttl);
            next.task=picker.checkpoint();
            next.expires=Math.min(cursor.expires,next.expires);
        }
        return {kind:'read',reason:op.name,text,cursor:next};
    }
    const cancel=/^(?:please )?(?:do not|don't|never|stop|cancel|abort|forget|skip)\b/i.test(query);
    if(/\b(?:all of|(?:full|complete) (?:list|listing|inventory) of)\b.*\b(pages|themes|styles|engines)\b/i.test(query)){
        if(cancel)return {kind:'cancel',reason:'negative',text:'No lookup was performed.'};
        return ask('unclear-list','Which single list should I retrieve, and do you want the entire list?');
    }
    const word=literalWord(query);
    if(word)return {kind:'answer',reason:'literal-word',text:word,fresh:!!cursor?.task};

    // Accept a complete reference to one of the visible positions. A bare
    // number, unnamed page, out-of-range choice or ambiguous pair grants nothing.
    const pageField=/^(?:please )?(?:what is|show(?: me)?|read|get|fetch|find) (?:the )?(slug|title) (?:of|for) (?:the )?(?:(first|second|third|last) (?:page|item)|(?:option|page|item) #?([1-9]\d?))[.?!]?$/i.exec(query);
    let pagePick:string|undefined;
    if(pageField){
        if(!allowed('pages_get'))return denied;
        const choices=cursor?.choices??[];
        const pick=interpretWorkspaceChoice(pageField[2]??('Option '+pageField[3]),choices,undefined);
        if(pick.kind!=='answer'||pick.ids?.length!==1)
            return ask('target','Which page? List the pages and use a visible position.');
        pagePick=pick.ids[0];
    }
    // Literal text transformations require no workspace access, including
    // when their subject contains the name of a tool or a page.
    if(/^(?:which|what|give|extract|return|tell|show)\b[^\n]{0,72}\b(?:word|letter|character|substring)\b.*(?:["“]| \/ |\b(?:in|from)\b)/i.test(query))
        return {kind:'answer',reason:'text-only',fresh:!!cursor?.task};
    const early=decide(query,allowed);
    if(early)return {...early,fresh:!!cursor?.task};
    const choices=cursor?.choices??[];
    const prior=cursor?.task?.task;
    const input:ReturnType<typeof interpretWorkspaceChoice>=pagePick && pageField ?
        {kind:'begin',key:'pages_get',ids:[pagePick],field:pageField[1].toLowerCase()} :
        interpretWorkspaceChoice(query,choices,prior);
    if(input.kind==='cancel')return {kind:'cancel',reason:'cancelled',text:'Cancelled. No further action will run.'};
    if(input.kind==='begin'||prior){
        if(prior?.stage==='read'&&input.kind==='replace'&&!input.question&&!input.disengaged)
            return smart;
        if(input.kind==='begin'&&!allowed(input.key,input.key==='pages_update'))return denied;
        if(input.kind==='replace'){
            if(input.question)return {kind:'answer',reason:'new-topic',fresh:true};
            return ask('expired-intent','Which request would you like to make?');
        }
        const host=()=>choiceHost(choices);
        const checkpoint=cursor?.task;
        const session=createClarifier(checkpoint?.sequence,checkpoint);
        const result=session.step(host(),(checkpoint?.sequence??0)+1,input,now(),ttl);
        const saved=session.checkpoint();
        const next=saved?{binding,choices,expires:Math.min(cursor?.expires??saved.expires,saved.expires),task:saved}:undefined;
        if(result.kind==='ask'){
            const names=result.ids.map(id=>choices.find(p=>p.id===id)?.name);
            return {...ask(result.need,{
                target:choices.length?'Which page should I use? Give its name or position in the list.':'Please list pages first, then choose a page by name or position.',
                choose:'Which page do you mean, '+names.join(' or ')+'?',
                field:'Do you want the title or the slug?',
                value:'What should the new title be? Reply with “New title: …”.',
            }[result.need]),cursor:next};
        }
        if(result.kind==='read'){
            const value=await session.read(result,host,now,signal,async(id,field)=>
                (await read({name:'pages_get',id},field==='title'?'title':'slug')).text);
            check();
            return value?{kind:'read',reason:'pages_get',text:value,cursor:next}:stopped;
        }
        if(result.kind==='review'&&allowed('pages_update',true)){
            return {kind:'review',reason:'approval-required',cursor:next,review:{name:'pages_update',args:{id:result.id,title:result.value}}};
        }
        return result.kind==='stop'?stopped:ask('orphan','Which request would you like to make?');
    }
    if(cancel)return {kind:'cancel',reason:'negative',text:'No lookup was performed.'};
    if(input.kind==='answer'||/^(?:(?:select|pick|choose|use) )?(?:option|item|choice|number) #?\d+[.!?]?$/i.test(query))
        return ask('orphan','Which request would you like to make?');
    if(/^(?:please )?(?:update|rename|change|edit|create|delete|trigger|publish)\b/i.test(query)&&!grants().some(t=>t.write))return denied;
    const calculation=workspaceCalculation(profile,query);
    if(calculation)return calculation;
    return smart;
}
