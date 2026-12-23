import {checkVisualReply,retryRows} from './control-plane/workspace-views.ts';
import type { StreamTextTransform, TextStreamPart, ToolSet } from 'ai';
import { WORKSPACE_DEFAULT_PROMPT } from './control-plane/adapters/frontbase.ts';
import { FIELD_INSTRUCTIONS } from './control-plane/workspace-resolution.ts';
import { fieldFallback, EXTRACTION_UNVERIFIED as unavailable } from './control-plane/workspace-extraction.ts';

const markers=['<|tool_call_start|>','<tool_call>','<tool>','<function='];

// Apply only to an explicit, evidence-only scalar request. A record locator
// cannot substantiate another field. Do not turn a rejected reply into a
// fabricated missing-value answer. The user can still ask for the ID itself.
function evidenceCheck(system:string,question?:string) {
    const fallback=question && fieldFallback(question);
    if(!question || question.length>2048 || !fallback ||
        system!==WORKSPACE_DEFAULT_PROMPT+'\n\n'+FIELD_INSTRUCTIONS ||
        !/\buse only (?:the )?(?:supplied|provided) (?:information|data|record)\b/i.test(question))return;
    const parts=question.split(/[.!?]\s+/);
    parts.pop(); // explicit output convention
    if(/^use only /i.test(parts.at(-1)??''))parts.pop();
    const ask=parts.pop()??'';
    if(!/^(?:what is|show|return|give|which)\s/i.test(ask) ||
        /\b(?:id|reference|ref|identifier|number|serial|locator)\b/i.test(ask))return;
    const data=parts.join(' ').toLowerCase();
    const refs=[...data.matchAll(/\b(?:reference|id|identifier|serial|ref)\s*[:=#]?\s+([a-z0-9_-]*\d[a-z0-9_-]*)\b/g)].map(m=>m[1]);
    if(!refs.length)return;
    return (text:string)=>{
        const word=text.trim().replace(/^[*"'_\x60]+|[*"'_\x60.]+$/g,'').trim().toLowerCase();
        if(!word || word.split(/[^\w-]+/).some(term=>refs.includes(term)))return false;
        if(word===fallback?.toLowerCase())return true;
        // A contiguous span is necessary, though not sufficient, to establish
        // attribution. Never report a model reply as a verified read.
        const from=data.indexOf(word);
        return from>=0 && !/[\w-]/.test(data[from-1]??'') && !/[\w-]/.test(data[from+word.length]??'');
    };
}

/** Workspace UI boundary only. Leave all real tool events to the SDK.
 * Hold a possible leading protocol marker across tokens. For explicit scalar
 * extraction, check the complete short value before the first visible token. */
export function workspaceOutput<T extends ToolSet>(system:string,question?:string,extract?:(text:string)=>string):StreamTextTransform<T>{
    const supported=extract?undefined:evidenceCheck(system,question);
    const visual=checkVisualReply(system,question);
    const check=extract??visual??(supported?((value:string)=>supported(value)?value:unavailable):undefined);
    return ()=>{
        const pending=new Map<string,string>();
        const hidden=new Set<string>();
        return new TransformStream<TextStreamPart<T>,TextStreamPart<T>>({
            transform(part,controller){
                if(part.type==='text-start')pending.set(part.id,'');
                if(part.type==='text-delta'){
                    if(hidden.has(part.id))return;
                    if(pending.has(part.id)){
                        const value=pending.get(part.id)!+part.text;
                        const prefix=value.trimStart().toLowerCase();
                        if(markers.some(m=>prefix.startsWith(m)) || (check && value.length>(visual?4096:512))){
                            pending.delete(part.id);
                            hidden.add(part.id);
                            controller.enqueue({...part,text:visual?retryRows:check?unavailable:'The model returned an invalid tool request. No such request was executed.'});
                            return;
                        }
                        if(check || (value.length<64 && markers.some(m=>m.startsWith(prefix)))){
                            pending.set(part.id,value);
                            return;
                        }
                        pending.delete(part.id);
                        controller.enqueue({...part,text:value});
                        return;
                    }
                }
                if(part.type==='text-end'){
                    const value=pending.get(part.id);
                    if(value)controller.enqueue({type:'text-delta',id:part.id,text:check ? check(value) : value});
                    pending.delete(part.id);
                    hidden.delete(part.id);
                }
                controller.enqueue(part);
            },
        });
    };
}
