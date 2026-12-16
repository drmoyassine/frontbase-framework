import type { DbRunner } from '@frontbase/edge-infra';
import { assembleEpisode, maxEpisodeEvents, memoryBinding, type AgentMemorySession,
    type CapturedInteraction,
    type MemoryDestination } from '@frontbase/agent/control-plane';
import { z } from 'zod';
import {type OfflineStore} from './offline-store.js';

const key=z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,95}$/);
const id=z.string().uuid().transform(value=>value.toLowerCase());
const timestamp=z.number().int().nonnegative().safe();
const base={id, order:z.number().int().min(1).max(maxEpisodeEvents),
    time:timestamp,text:z.string().min(1).max(1024).refine(s=>!!s.trim()&&!s.includes('\0'))};
const dated={...base,field:key.optional()};
const eventSchema=z.discriminatedUnion('kind',[
    z.object({...dated,kind:z.literal('user'),retryOf:id.optional()}).strict(),
    z.object({...dated,kind:z.literal('application')}).strict(),
    z.object({...base,kind:z.literal('assistant'),replyTo:id,outcome:z.enum(['ok','cancelled','failed'])}).strict(),
    z.object({...dated,kind:z.literal('tool'),replyTo:id,outcome:z.enum(['ok','failed'])}).strict(),
    z.object({...base,kind:z.literal('finish')}).strict(),
]);
const authorId=z.string().regex(/^[0-9a-f]{64}$/);
const stored=z.object({author:authorId,event:eventSchema}).strict();
/** Local server capability. Never pass browser-supplied event envelopes
 * through this adapter. Application observations, tool results, sequence
 * numbers and explicit closure must originate at the trusted host. */
export function episodeSession(db:DbRunner,tenant:string,binding:string,author:string,
    permitted:(write?:boolean,destination?:MemoryDestination)=>Promise<boolean>,
    forTask:(task:string)=>Promise<{store:OfflineStore;scope:string}>):Pick<AgentMemorySession,'episodes'> {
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
            const events:CapturedInteraction[]=[];
            for(;;){
                const page=await store.sync({scope,cursor,changes:[]},new Date().toISOString());
                for(const record of page.records){
                    if(record.deleted||record.kind!=='record'||record.version!==1)return null;
                    const {event,author}=stored.parse(record.value);
                    if(record.key!==String(event.order)||record.op!==event.id)return null;
                    events.push({...event,author});
                }
                if(events.length>maxEpisodeEvents)return null;
                if(!page.more)break;
                if(page.cursor===cursor||!await permitted(false,destination))return null;
                cursor=page.cursor;
            }
            const episode=assembleEpisode(task,events);
            if(before!==await revision()||!await permitted(false,destination))return null;
            return {episode,events};
        }catch{return null;}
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
                const accepted=await store.appendRecord(String(event.order),event.id,{author,event},new Date().toISOString());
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
                return {kind:'note',text:item.text};
            }};
        },
    };
    return {episodes};
}
