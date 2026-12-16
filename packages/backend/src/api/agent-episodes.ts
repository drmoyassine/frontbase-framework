import type { DbRunner } from '@frontbase/edge-infra';
import { assembleEpisode, maxEpisodeEvents, memoryBinding, resolveIntelligence, type AgentMemorySession,
    type CapturedInteraction, type IntelligenceEvent, type IntelligencePlan, type IntelligenceProfile,
    type MemoryDestination } from '@frontbase/agent/control-plane';
import { proposalBook, type ProposalStorage } from './agent-proposals.js';
import { z } from 'zod';
import {offlineRequest,type OfflineStore} from './offline-store.js';

const key=z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,95}$/);
const id=z.string().uuid().transform(value=>value.toLowerCase());
const timestamp=z.number().int().nonnegative().safe();
const base={id, order:z.number().int().min(1).max(maxEpisodeEvents),
    time:timestamp,text:z.string().min(1).max(1024).refine(s=>!!s.trim()&&!s.includes('\0'))};
const dated={...base,field:key.optional(),validFrom:timestamp.optional(),validUntil:timestamp.optional()};
const eventSchema=z.discriminatedUnion('kind',[
    z.object({...dated,kind:z.literal('user'),retryOf:id.optional()}).strict(),
    z.object({...dated,kind:z.literal('application')}).strict(),
    z.object({...dated,field:key,kind:z.literal('proposal')}).strict(),
    z.object({...base,kind:z.literal('assistant'),replyTo:id,outcome:z.enum(['ok','cancelled','failed'])}).strict(),
    z.object({...dated,kind:z.literal('tool'),replyTo:id,outcome:z.enum(['ok','failed'])}).strict(),
    z.object({...base,kind:z.literal('finish')}).strict(),
]).refine(e=>!('validUntil' in e)||e.validUntil===undefined||e.validUntil>(e.validFrom??e.time));
const authorId=z.string().regex(/^[0-9a-f]{64}$/);
const stored=z.object({author:authorId,event:eventSchema}).strict();
const retirement=z.object({author:authorId,retired:key}).strict();
const planSchema=z.object({
    tasks:z.array(key).min(1).max(16),
    fields:z.array(z.object({field:key,kind:z.enum(['preference','fact','decision','goal'])}).strict()).min(1).max(64),
}).strict().refine(p=>new Set(p.tasks).size===p.tasks.length &&
    new Set(p.fields.map(f=>f.field)).size===p.fields.length);
const tag=(field:string)=>'retire:'+field;
type Source={event:z.infer<typeof eventSchema>;author:string;recordedAt:number;version:number};

/** Local server capability. Never pass browser-supplied event envelopes
 * through this adapter. Application observations, tool results, sequence
 * numbers and explicit closure must originate at the trusted host. */
export function episodeSession(db:DbRunner,tenant:string,binding:string,author:string,
    permitted:(write?:boolean,destination?:MemoryDestination)=>Promise<boolean>,
    forTask:(task:string)=>Promise<{store:OfflineStore;scope:string}>,
    storage:ProposalStorage):Pick<AgentMemorySession,'episodes'|'intelligence'|'proposals'> {
    async function scan(task:string,destination?:MemoryDestination){
        if(!key.safeParse(task).success||!await permitted(false,destination))return null;
        try{
            const {store,scope}=await forTask(task);
            const revision=async()=>{
                const [row]=await db.query(
                    'SELECT seq,request_hash FROM offline_changes WHERE tenant_slug=? AND scope_hash=? ORDER BY seq DESC LIMIT 1',
                    [tenant,scope]);
                return row?String(row.seq)+'/'+row.request_hash:'';
            };
            const before=await revision();
            if(!before)return null;
            let cursor='';
            const records:Source[]=[];
            const retired=new Map<string,{author:string;op:string}>();
            for(;;){
                const times=new Map<string,number>();
                const page=await store.sync({scope,cursor,changes:[]},new Date().toISOString(),
                    (op,time)=>times.set(op,time));
                for(const record of page.records){
                    if(record.deleted||record.kind!=='record')return null;
                    if(record.key.startsWith('retire:')){
                        const value=retirement.parse(record.value);
                        if(record.version!==1||record.key!==tag(value.retired))return null;
                        retired.set(value.retired,{op:record.op,author:value.author});
                        continue;
                    }
                    const {event,author}=stored.parse(record.value);
                    if(record.key!==String(event.order))return null;
                    if(record.version===1?record.op!==event.id:record.version!==2||event.text!=='[erased]')return null;
                    records.push({event,author,recordedAt:timestamp.parse(times.get(record.op)),version:record.version});
                }
                if(records.length>maxEpisodeEvents||retired.size>maxEpisodeEvents)return null;
                if(!page.more)break;
                if(page.cursor===cursor||!await permitted(false,destination))return null;
                cursor=page.cursor;
            }
            // A marker hides the whole field even if cleanup stopped between
            // two pages. Preserve the request skeleton for unrelated replies.
            const events:CapturedInteraction[]=[];
            const causal:CapturedInteraction[]=[];
            const evidence:IntelligenceEvent[]=[];
            for(const {event,author,recordedAt,version} of records){
                if('field' in event&&event.field&&retired.has(event.field)){
                    const masked={...event,author,text:'[erased]'};
                    if(masked.kind!=='proposal')delete masked.field;
                    causal.push(masked);
                }else{
                    if(version!==1)return null;
                    const live={...event,author};
                    causal.push(live);
                    events.push(live);
                    if('field' in event&&event.field)evidence.push({...live,task,recordedAt});
                }
            }
            const episode=assembleEpisode(task,causal);
            if(before!==await revision()||!await permitted(false,destination))return null;
            return {episode,events,records,retired,evidence,scope,store,revision:before,current:async()=>before===await revision()};
        }catch{return null;}
    }

    /** A plan names the complete authorized evidence set for one profile.
     * Recompute on each read. No persisted inferred value or summary cache. */
    function intelligence(input:IntelligencePlan):IntelligenceProfile{
        const plan=planSchema.parse(input);
        const definition=(name:string)=>plan.fields.find(f=>f.field===name);
        async function load(destination?:MemoryDestination){
            const events:IntelligenceEvent[]=[];
            const retired=new Set<string>();
            const checks:(()=>Promise<boolean>)[]=[];
            for(const task of plan.tasks){
                const page=await scan(task,destination);
                if(!page?.episode||page.episode.missing.length)return null;
                checks.push(page.current);
                events.push(...page.evidence);
                for(const name of page.retired.keys())retired.add(name);
            }
            // Reject evidence that changed while reading another task.
            for(const check of checks)if(!await check())return null;
            if(!await permitted(false,destination))return null;
            return events.filter(e=>'field' in e&&e.field&&!retired.has(e.field));
        }
        async function state(name:string,asOf?:number,destination?:MemoryDestination){
            const field=definition(name);
            if(!field||(asOf!==undefined&&!timestamp.safeParse(asOf).success))return null;
            const events=await load(destination);
            if(!events)return null;
            const now=Date.now();
            if(asOf!==undefined&&asOf>now)return null;
            return resolveIntelligence(name,field.kind,events,asOf??now);
        }
        return {
            async lookup(name,asOf){return (await state(name,asOf))?.answer??null;},
            async history(name){return (await state(name))?.history??null;},
            async summary(){
                const events=await load();
                if(!events)return null;
                const lines:string[]=[];
                const now=Date.now();
                let remaining=1024;
                for(const {field,kind} of plan.fields){
                    const {answer}=resolveIntelligence(field,kind,events,now);
                    if(answer.status!=='known')continue;
                    const line=field+': '+JSON.stringify(answer.entry.text);
                    if(line.length+(lines.length?1:0)>remaining)continue;
                    remaining-=line.length+(lines.length?1:0);
                    lines.push(line);
                }
                return lines.join('\n');
            },
            reference(name,asOf){
                return {async read(recipient,destination,signal){
                    signal.throwIfAborted();
                    if(!destination||memoryBinding(recipient)!==binding)return null;
                    const answer=(await state(name,asOf,destination))?.answer;
                    signal.throwIfAborted();
                    return answer?.status==='known'&&memoryBinding(recipient)===binding?
                        {kind:answer.entry.kind,text:answer.entry.text}:null;
                }};
            },
            async forget(name){
                if(!definition(name)||!await permitted(true))return 'denied';
                try{
                    for(const task of plan.tasks){
                        const page=await scan(task);
                        if(!page||!await permitted(true))return 'retry';
                        const prior=page.retired.get(name);
                        if(!prior&&page.retired.size>=maxEpisodeEvents)return 'retry';
                        const {scope,store}=page;
                        // Retire first. Replaying its receipt also finishes SQL
                        // cleanup if the prior response was lost after commit.
                        const mark={op:prior?.op??crypto.randomUUID(),base:0,kind:'record',key:tag(name),
                            deleted:false,value:{retired:name,author:prior?.author??author}};
                        const result=await store.sync(offlineRequest.parse({scope,changes:[mark]}),new Date().toISOString());
                        if(!result.accepted.includes(mark.op))return 'retry';
                        const marked=await scan(task);
                        if(!marked?.retired.has(name))return 'retry';
                        const erase=marked.records.filter(r=>r.version===1&&'field' in r.event&&r.event.field===name);
                        for(let i=0;i<erase.length;i+=16){
                            const changes=erase.slice(i,i+16).map(({event,author})=>({
                                op:crypto.randomUUID(),base:1,kind:'record',key:String(event.order),deleted:false,
                                value:{author,event:{...event,text:'[erased]'}},
                            }));
                            const response=await store.sync(offlineRequest.parse({scope,changes}),new Date().toISOString());
                            if(response.conflicts.length)return 'retry';
                        }
                    }
                    return await permitted(true)?'erased':'denied';
                }catch{return 'retry';}
            },
        };
    }

    const episodes:AgentMemorySession['episodes'] = {
        async capture(task,input){
            const parsed=eventSchema.safeParse(input);
            if(!key.safeParse(task).success||!parsed.success||!await permitted(true))return 'denied';
            const event=parsed.data;
            try{
                const {store}=await forTask(task);
                // Both identifier and position are unique inside this task.
                // A retry after a lost ACK uses exactly the same request.
                const accepted=await store.appendRecord(String(event.order),event.id,{author,event},new Date().toISOString(),
                    'field' in event&&event.field?tag(event.field):undefined);
                if(!await permitted(true))return 'denied';
                return accepted?'accepted':'conflict';
            }catch{
                if(!await permitted(true))return 'denied';
                throw Error('Interaction capture unavailable.');
            }
        },
        async read(task){return (await scan(task))?.episode??null;},
        async source(task,source){
            const parsed=id.safeParse(source);
            if(!parsed.success)return null;
            return (await scan(task))?.events.find(row=>row.id===parsed.data)??null;
        },
        reference(task,name){
            return {async read(recipient,destination,signal){
                signal.throwIfAborted();
                if(!key.safeParse(name).success||!destination||memoryBinding(recipient)!==binding)return null;
                const page=await scan(task,destination);
                signal.throwIfAborted();
                const item=page?.episode?.claims.find(row=>row.field===name);
                if(!page||!item||memoryBinding(recipient)!==binding)return null;
                // The legacy operation returns the last causal receipt. For
                // dated fields, never disclose a future or expired receipt,
                // or silently select another source to fill its place.
                if(page.evidence.some(e=>'field' in e&&e.field===name&&
                    (e.validFrom!==undefined||e.validUntil!==undefined))){
                    const {answer}=resolveIntelligence(name,'fact',page.evidence,Date.now());
                    if(answer.status!=='known'||answer.entry.source.id!==item.source)return null;
                }
                return {kind:'note',text:item.text};
            }};
        },
    };
    return {episodes,intelligence,proposals:plan=>proposalBook(plan,author,storage,scan,permitted)};
}
