/**
 * 3B experiment. The application supplies an ordered, authorized view and an
 * authenticated turn number. Neither a transcript nor a model can grant access.
 * One instance per chat. Keep checkpoints in the host's protected conversation
 * store. No checkpoint authorizes a side effect or carries a previous approval.
 */
export type ClarificationScope = {
    workspace:string; user:string; session:string; agent:string; revision:string; permissions:string; chat:string;
};
export type ClarificationHost = {
    scope:ClarificationScope; choices:readonly string[];
    // Unique keys refer to host operations. Only read operations may dispatch.
    operations:readonly {key:string; write:boolean; fields:readonly string[]}[];
};
export type ClarificationInput =
    | {kind:'begin'; key:string; ids?:string[]; field?:string; value?:string}
    | {kind:'answer'; ids?:string[]; field?:string; value?:string; correct?:boolean}
    | {kind:'cancel'|'replace'|'uncertain'};
type Request = {key:string; ids:string[]; field?:string; value?:string; stage:'pending'|'review'|'read'};
export type ClarificationCheckpoint = {
    version:1; scope:string; sequence:number; expires:number; task?:Request;
};
type Next =
    | {kind:'stop'|'pass'|'orphan'|'cancel'|'duplicate'}
    | {kind:'ask'; need:'target'|'choose'|'field'|'value'; ids:string[]}
    | {kind:'review'; key:string; id:string; field:string; value:string}
    | {kind:'read'; key:string; id:string; field:string; sequence:number};

const valid=(s:unknown):s is string=>typeof s==='string'&&s.trim().length>0&&s.length<=256&&!/[\p{Cc}\p{Zl}\p{Zp}]/u.test(s);
const unique=(ids:readonly string[])=>Array.isArray(ids)&&ids.length<=64&&ids.every(valid)&&new Set(ids).size===ids.length;
function binding(host:ClarificationHost){
    const {workspace,user,session,agent,revision,permissions,chat}=host.scope;
    const scope=[workspace,user,session,agent,revision,permissions,chat];
    if(!scope.every(valid)||!unique(host.choices)||!unique(host.operations.map(o=>o.key))||
        !host.operations.every(o=>typeof o.write==='boolean'&&unique(o.fields)&&o.fields.length))return '';
    // Reordering invalidates ordinals, even when the choices still have the same membership.
    return JSON.stringify([scope,host.choices,host.operations.map(o=>[o.key,o.write,o.fields])]);
}
function operation(task:Request,host:ClarificationHost){
    const op=host.operations.find(t=>t.key===task.key);
    if(!op||!unique(task.ids)||task.ids.some(id=>!host.choices.includes(id))||
        (task.field!==undefined&&!op.fields.includes(task.field))||
        (task.value!==undefined&&(!op.write||!valid(task.value)))||
        !['pending','review','read'].includes(task.stage))return;
    if(task.stage!=='pending' && (ask(task,op.write)||(task.stage==='review')!==op.write))return;
    return op;
}
function ask(task:Request,write:boolean):Next|undefined{
    const need=!task.ids.length?'target':task.ids.length>1?'choose':!task.field?'field':write&&!task.value?'value':null;
    if(need)return {kind:'ask',need,ids:[...task.ids]};
}

/** The serial host persists its high-water turn number independently of any
 * expiring checkpoint. Supply that number on restart to reject stale state. */
export function createClarifier(lastSequence=0,saved?:ClarificationCheckpoint){
    if(!Number.isSafeInteger(lastSequence)||lastSequence<0)throw Error('Invalid conversation position');
    let sequence=lastSequence;
    let state=saved?.version===1&&saved.sequence===sequence&&Number.isFinite(saved.expires)?structuredClone(saved):undefined;
    let ticket:Extract<Next,{kind:'read'}>|undefined;
    function stop():Next{state=undefined;ticket=undefined;return {kind:'stop'};}
    function step(host:ClarificationHost,turn:number,input:ClarificationInput,now:number,ttl:number):Next{
        if(!Number.isSafeInteger(turn)||turn<1)return stop();
        if(turn<=sequence)return {kind:'duplicate'};
        ticket=undefined;
        const skipped=turn!==sequence+1;
        sequence=turn;
        const scope=binding(host);
        if(!scope||skipped||!Number.isSafeInteger(now)||!Number.isSafeInteger(ttl)||ttl<=0||!Number.isSafeInteger(now+ttl)||
            (state&&(state.scope!==scope||state.expires<=now||!state.task||!operation(state.task,host))))return stop();
        const previous=state?.task;
        const expires=input.kind==='begin'||!state?now+ttl:state.expires;
        state=undefined;
        if(input.kind==='cancel')return {kind:'cancel'};
        if(input.kind==='replace')return {kind:'pass'};
        if(input.kind==='uncertain'){
            if(!previous||previous.stage!=='pending')return {kind:'orphan'};
            state={version:1,scope,expires,sequence,task:previous};
            return ask(previous,host.operations.find(t=>t.key===previous.key)!.write)??stop();
        }
        if(input.kind!=='begin'&&input.kind!=='answer')return stop();
        if(input.kind==='answer'&&(!previous||(previous.stage!=='pending'&&!input.correct)))return {kind:'orphan'};
        if(input.kind==='answer'&&!input.ids&&!input.field&&!input.value)return stop();
        const prior=input.kind==='begin'?undefined:previous;
        const task:Request={
            stage:'pending',key:input.kind==='begin'?input.key:previous!.key,
            ids:[...(input.ids??prior?.ids??[])],field:input.field??prior?.field,value:input.value??prior?.value,
        };
        const op=operation(task,host);
        if(!op)return stop();
        if(input.kind==='answer'&&prior&&!input.correct&&prior.ids.length&&input.ids?.some(id=>!prior.ids.includes(id)))return stop();
        state={version:1,scope,expires,sequence,task};
        const question=ask(task,op.write);
        if(question)return question;
        const [id]=task.ids,field=task.field!,key=task.key;
        if(op.write){
            task.stage='review';
            return {kind:'review',key,id,field,value:task.value!};
        }
        task.stage='read';
        if(prior?.stage==='read'&&prior.ids[0]===id&&prior.field===field)return {kind:'duplicate'};
        ticket=Object.freeze({kind:'read',key,id,field,sequence});
        return ticket;
    }
    return {
        step,
        checkpoint:()=>state?structuredClone(state):undefined,
        pending:()=>state?.task?structuredClone(state.task):undefined,
        /** Consume the receipt before awaiting I/O. Check the grant again before disclosure. */
        async read<T>(plan:Extract<Next,{kind:'read'}>,host:()=>ClarificationHost,clock:()=>number,
            signal:AbortSignal,run:(id:string,field:string)=>Promise<T>):Promise<T|undefined>{
            if(!ticket||ticket!==plan)return;
            ticket=undefined;
            const active=()=>!signal.aborted&&state?.sequence===plan.sequence&&clock()<state.expires&&state.scope===binding(host());
            const release=()=>{if(state?.sequence===plan.sequence)stop();};
            if(!active()){release();return;}
            try{
                const result=await run(plan.id,plan.field);
                if(active())return result;
                release();
            }catch(error){release();throw error;}
        }
    };
}
