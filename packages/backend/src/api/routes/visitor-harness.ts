import { z } from 'zod';
import { isVisitorPolicy } from '@frontbase/agent/control-plane';
import {publicVisitorTurn, type VisitorTurnProfile} from '@frontbase/agent/control-plane';
import {runWorkspaceHarnessTurn,workspaceCompatibleModel} from '@frontbase/agent/workspace-turn';
import type {WorkspaceAI} from './workspace-models.js';

type Guest=VisitorTurnProfile & {runtime:string};
type Message={role:'user'|'assistant';content:string};

/** Keep the public OpenAI stream. Forward text only, never tool events, traces or provider errors. */
export async function visitorReply(
    binding:WorkspaceAI, model:string, profile:Guest, history:Message[], timezone:string|undefined,
    signal:AbortSignal, current:()=>Promise<Guest|null|undefined>,
) {
    const plan=publicVisitorTurn(profile,history,history.at(-1)!.content,timezone);
    if (plan.loop.turnBudgetMs) signal = AbortSignal.any([signal, AbortSignal.timeout(plan.loop.turnBudgetMs)]);
    const check=async()=>{
        signal.throwIfAborted();
        const now=await current();
        if(!now || now.runtime!=='docker' || now.clock!==profile.clock || now.instructions!==profile.instructions ||
            JSON.stringify(now.policy)!==JSON.stringify(profile.policy))
            throw Error('Visitor agent changed.');
        signal.throwIfAborted();
    };
    const response=await runWorkspaceHarnessTurn({
        execution:'server',name:'Frontbase Agent',systemPrompt:plan.system,messages:plan.messages,
        loop:plan.loop,generation:plan.generation,tools:plan.tools.map(tool=>({...tool,
            run:async()=>{await check(); return tool.run();},
        })),signal,context:{window:binding.contextWindow??4096,...plan.contextLimits},
        model:workspaceCompatibleModel(model,async(input,init)=>{
            const request=new Request(input,init);
            const packet=await request.json() as {messages:Message[];tools?:{function?:{name?:string}}[];tool_choice?:unknown};
            if(packet.tools?.some(tool=>!plan.tools.some(t=>t.name===tool.function?.name)))
                throw Error('Visitor tool unavailable.');
            await check();
            const stream=await binding.run(model,{messages:packet.messages,stream:true,
                ...(packet.tools?.length && {tools:packet.tools,tool_choice:packet.tool_choice}),
                ...(plan.generation.topP!=null && {top_p:plan.generation.topP}),
                max_tokens:plan.generation.maxOutputTokens,temperature:plan.generation.temperature},
                AbortSignal.any([request.signal,signal]));
            return new Response(stream,{headers:{'content-type':'text/event-stream'}});
        }),
    });
    if(!response.ok||!response.body)throw Error('Visitor unavailable.');
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
    const encoder=new TextEncoder();
    const frame=(content:string,stop:boolean)=>encoder.encode('data: '+JSON.stringify({
        choices:[{index:0,delta:{content},finish_reason:stop?'stop':null}],
    })+'\n\n'+(stop?'data: [DONE]\n\n':''));
    // Hold one delta so a pre-stream failure can still return HTTP 503 and
    // only a normally completed generation receives a stop marker.
    async function* chunks(){
        let pending='',buffer='',started=false,finished=false;
        try{
            for(;;){
                signal.throwIfAborted();
                const {value,done}=await reader.read();
                if(done)break;
                buffer+=value;
                const lines=buffer.split('\n');
                buffer=lines.pop()!;
                for(const line of lines){
                    if(!line.startsWith('data: {'))continue;
                    const event=JSON.parse(line.slice(6));
                    if(['error','abort'].includes(event.type)||event.type==='tool-error')
                        throw Error('Visitor unavailable.');
                    if(event.type==='finish')finished=!['error','content-filter','length'].includes(event.finishReason);
                    if(event.type!=='text-delta' || typeof event.delta!=='string' || !event.delta)continue;
                    if(!started){await check(); started=true;}
                    signal.throwIfAborted();
                    if(pending)yield frame(pending,false);
                    pending=event.delta;
                }
            }
            if(!finished || !pending)throw Error('Visitor interrupted.');
            await check();
            yield frame(pending,true);
        }finally{await reader.cancel().catch(()=>{});}
    }
    const iterator=chunks();
    const first=await iterator.next();
    if(first.done)throw Error('Visitor unavailable.');
    return new ReadableStream<Uint8Array>({
        start(controller){controller.enqueue(first.value);},
        async pull(controller){
            const next=await iterator.next();
            if(next.done)controller.close();
            else controller.enqueue(next.value);
        },
        async cancel(){await reader.cancel().catch(()=>{});await iterator.return();},
    });
}

// Authenticated dry run. A draft can only exercise the same local read adapters
// as a published visitor. Never accept a source, tenant, tool or system message.
export async function previewVisitor(binding:WorkspaceAI, model:string, input:unknown, signal:AbortSignal) {
    const result=z.object({
        instructions:z.string().max(2000), clock:z.boolean(), policy:z.unknown(),
        messages:z.array(z.object({role:z.enum(['user','assistant']),content:z.string().min(1).max(3000)}).strict()).min(1).max(30),
        timezone:z.string().max(100).optional(),
    }).strict().safeParse(input);
    if(!result.success || !isVisitorPolicy(result.data.policy) || result.data.messages.at(-1)?.role!=='user')
        return Response.json({detail:'Invalid public preview.'},{status:400});
    const profile={instructions:result.data.instructions,clock:result.data.clock,policy:result.data.policy,runtime:'docker'};
    try {
        const stream=await visitorReply(binding,model,profile,result.data.messages,result.data.timezone,
            AbortSignal.any([signal,AbortSignal.timeout(90000)]),async()=>profile);
        return new Response(stream,{headers:{'content-type':'text/event-stream','cache-control':'no-store'}});
    } catch {return Response.json({detail:'Visitor preview unavailable.'},{status:503});}
}
