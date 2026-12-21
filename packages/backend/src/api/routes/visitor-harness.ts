import {publicVisitorTurn} from '@frontbase/agent/control-plane';
import {runWorkspaceHarnessTurn,workspaceCompatibleModel} from '@frontbase/agent/workspace-turn';
import type {WorkspaceAI} from './workspace-models.js';

type Guest={instructions:string;clock:boolean;runtime:string};
type Message={role:'user'|'assistant';content:string};

/** Keep the public OpenAI stream. Forward text only, never tool events, traces or provider errors. */
export async function visitorReply(
    binding:WorkspaceAI, model:string, profile:Guest, history:Message[], timezone:string|undefined,
    signal:AbortSignal, current:()=>Promise<Guest|null|undefined>,
) {
    const plan=publicVisitorTurn(profile,history,history.at(-1)!.content,timezone);
    const check=async()=>{
        signal.throwIfAborted();
        const now=await current();
        if(!now || now.runtime!=='docker' || now.clock!==profile.clock || now.instructions!==profile.instructions)
            throw Error('Visitor agent changed.');
        signal.throwIfAborted();
    };
    const response=await runWorkspaceHarnessTurn({
        execution:'server',name:'Frontbase Agent',systemPrompt:plan.system,messages:plan.messages,
        loop:plan.loop,generation:plan.generation,tools:[],signal,context:{window:binding.contextWindow??4096},
        model:workspaceCompatibleModel(model,async(input,init)=>{
            const request=new Request(input,init);
            const packet=await request.json() as {messages:Message[];tools?:unknown[]};
            if(packet.tools?.length)throw Error('Visitor tools unavailable.');
            await check();
            const stream=await binding.run(model,{messages:packet.messages,stream:true,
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
                    if(['error','abort'].includes(event.type)||event.type.startsWith('tool-'))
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
