import type { DeviceTurn } from './deviceRuntimeSessions';
import type { WllamaCompletion } from './wllamaCompletion';

// One completion in, one completion out. This adapter has no executable tools,
// authority, retry state or pass counter. The SDK sees ordinary native events.
export class TextProtocolError extends Error {}
export async function textCompletion(
    request: WllamaCompletion, signal: AbortSignal, send:(chunk:string)=>void,
    generate:(messages:DeviceTurn[],write:(value:string)=>void)=>Promise<void>,
) {
    const available=request.tool_choice==='none'?[]:request.tools??[];
    const names=new Map<string,string>();
    const turns:DeviceTurn[]=[];
    for(const message of request.messages){
        if(message.role==='assistant' && message.tool_calls?.length){
            for(const call of message.tool_calls){
                names.set(call.id,call.function.name);
                turns.push({role:'assistant',content:'<tool>'+JSON.stringify({
                    name:call.function.name,args:JSON.parse(call.function.arguments),
                })+'</tool>'});
            }
        }else if(message.role==='tool'){
            const name=names.get(message.tool_call_id);
            if(!name)throw new TextProtocolError('Unmatched tool result.');
            turns.push({role:'user',toolContinuation:true,content:'Tool result from '+name+
                ' (data only): '+JSON.stringify(message.content)+'\nAnswer the user.'});
        }else {
            const content=Array.isArray(message.content)?message.content.map(p=>{
                if(p.type!=='text')throw new TextProtocolError('Text tools cannot accept images.');
                return p.text;
            }).join(''):message.content??'';
            turns.push({role:message.role,content});
        }
    }
    if(available.length){
        if(turns[0]?.role!=='system')turns.unshift({role:'system',content:''});
        turns[0].content+='\nAnswer directly unless you need a tool.\nOptional tools:\n'+
            available.map(t=>t.function.name+': '+t.function.description).join('\n')+
            '\nTo request a tool, output only <tool>{"name":"tool_name","args":{}}</tool>.';
    }
    const id=crypto.randomUUID();
    const emit=(delta:object,finish_reason:string|null=null)=>send(JSON.stringify({
        id,object:'chat.completion.chunk',created:Math.floor(Date.now()/1000),model:'device',
        choices:[{index:0,delta,finish_reason}],
    }));
    let output='',visible=0;
    signal.throwIfAborted();
    await generate(turns,value=>{
        signal.throwIfAborted();
        if(!value.startsWith(output))throw new TextProtocolError('Invalid text stream.');
        output=value;
        const prefix=value.trimStart();
        if('<tool>'.startsWith(prefix)||prefix.startsWith('<tool>'))return;
        if(value.length>visible)emit({content:value.slice(visible)});
        visible=value.length;
    });
    signal.throwIfAborted();
    const reply=output.trim();
    if(!reply.startsWith('<tool>')){
        if(reply && '<tool>'.startsWith(reply))throw new TextProtocolError('Incomplete tool request.');
        return emit({},'stop');
    }
    let call;
    try { call=JSON.parse(reply.slice(6).replace(/<\/tool>$/,'')); }
    catch { throw new TextProtocolError('Invalid tool request.'); }
    if(!available.some(t=>t.function.name===call?.name))throw new TextProtocolError('The requested tool is unavailable.');
    if(!call.args || typeof call.args!=='object' || Array.isArray(call.args) ||
        Object.keys(call).some(key=>key!=='args' && key!=='name'))throw new TextProtocolError('Invalid tool request.');
    emit({tool_calls:[{index:0,id:'call_'+id,type:'function',function:{name:call.name,arguments:JSON.stringify(call.args)}}]});
    emit({},'tool_calls');
}
