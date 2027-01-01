import type {DbRunner} from '@frontbase/edge-infra';
import {z} from 'zod';

const milestone=z.discriminatedUnion('stage',[
    z.object({stage:z.literal('qualified')}).strict(),
    z.object({stage:z.literal('won'),currency:z.string().regex(/^[A-Z]{3}$/),amountMinor:z.number().int().min(0).max(1e11)}).strict(),
]);
export const confirmation=z.object({
    submissionId:z.string().regex(/^[a-zA-Z0-9_-]{8,128}$/),outcome:milestone
}).strict();

type Outcome=z.infer<typeof milestone>;
type Link={id:string;channel:string;kind:string;outcome?:Outcome};
const prefix='vu:c:';
const key=(at:string,submission:string)=>prefix+at.slice(0,10)+':'+submission;
export async function capture(db:DbRunner,tenant:string,from:string,id:string,submission:string,kind:string,at:string){
    // Only consider visits that explicitly opted in to outcome linking.
    // D1 limits LIKE pattern length. Match the exact serialized key
    // prefix separately from the fixed opt-in flag on all adapters.
    const prefix=JSON.stringify({id}).slice(0,-1)+',';
    const [visit]=await db.query('SELECT value FROM settings WHERE tenant_slug=? AND key>=? AND key<? AND substr(value,1,?)=? AND value LIKE ? AND updated_at<=? ORDER BY key ASC LIMIT 1',
        [tenant,'vu:v:'+from,'vu:v:9',prefix.length,prefix,'%"attribution":true%',at]);
    if(!visit)return;
    const {channel}=JSON.parse(String(visit.value));
    if(!['AI','Search','Social','Direct / unknown','Referral','Internal','Off'].includes(channel))return;
    const entry:Link={id,kind,channel};
    await db.exec(`INSERT INTO settings (tenant_slug,key,value,updated_at)
        SELECT tenant_slug,?,?,? FROM public_inquiries WHERE tenant_slug=? AND id=? AND created_at=? AND expires_at>?
        ON CONFLICT(tenant_slug,key) DO NOTHING`,[key(at,submission),JSON.stringify(entry),at,tenant,submission,at,at]);
}

// A trusted administrator can attest to a milestone. Workflow success alone is
// not evidence of a sale. Never accept outcomes directly from a visitor.
export async function confirm(db:DbRunner,tenant:string,from:string,at:string,input:z.infer<typeof confirmation>){
    const [r]=await db.query('SELECT created_at FROM public_inquiries WHERE tenant_slug=? AND id=? AND created_at>=? AND expires_at>?',
        [tenant,input.submissionId,from,at]);
    if(!r)return 404;
    const k=key(String(r.created_at),input.submissionId);
    const [v]=await db.query('SELECT value FROM settings WHERE tenant_slug=? AND key=?',[tenant,k]);
    if(!v)return 404;
    const data=JSON.parse(String(v.value)) as Link;
    if(data.outcome?.stage==='won'||data.outcome?.stage===input.outcome.stage)
        return JSON.stringify(data.outcome)===JSON.stringify(input.outcome)?200:409;
    const n=await db.exec('UPDATE settings SET value=?,updated_at=? WHERE tenant_slug=? AND key=? AND value=?',
        [JSON.stringify({...data,outcome:input.outcome}),at,tenant,k,v.value]);
    return n===1?200:409;
}

export async function attribution(db:DbRunner,tenant:string,from:string,at:string){
    const entries=await db.query(`SELECT s.value,p.workflow_status FROM settings s
        JOIN public_inquiries p ON p.tenant_slug=s.tenant_slug AND s.key='vu:c:'||substr(p.created_at,1,10)||':'||p.id
        WHERE s.tenant_slug=? AND s.key>=? AND s.key<? AND p.expires_at>? AND p.created_at<=?
        ORDER BY s.key DESC LIMIT 1001`,[tenant,prefix+from,prefix+'9',at,at]);
    const bySource=new Map<string,{channel:string;linked:number;confirmed:number;won:number}>();
    const totals=new Map<string,number>();
    const add=(k:string,n=1)=>totals.set(k,(totals.get(k)??0)+n);
    for(const r of entries.slice(0,1000)){
        const {channel,kind,outcome}=JSON.parse(String(r.value)) as Link;
        const group=bySource.get(channel)??{channel,linked:0,confirmed:0,won:0};
        group.linked++;
        if(outcome)group.confirmed++;
        if(outcome?.stage==='won')group.won++;
        bySource.set(channel,group);
        add(channel+' · '+kind);
        if(r.workflow_status==='completed')add(channel+' · workflow completed');
        if(outcome)add(channel+' · '+outcome.stage);
        if(outcome?.stage==='won')add(channel+' · '+outcome.currency+' minor units',outcome.amountMinor);
    }
    return {rows:[...totals],sources:[...bySource.values()],partial:entries.length>1000};
}
