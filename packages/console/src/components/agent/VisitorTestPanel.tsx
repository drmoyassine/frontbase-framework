import { useEffect, useRef, useState } from 'react';
import type { BrowserModel } from '@frontbase/agent/browser-models';
import type { VisitorPolicy } from '@frontbase/agent/control-plane';
import { Button } from '@/components/ui/button';

type Message = { role:'user'|'assistant'; content:string };
export default function VisitorTestPanel({instructions, policy, model, docker, clock, views}:{
    instructions:string; policy:VisitorPolicy; model:BrowserModel['id']; docker:boolean; clock:boolean; views:boolean;
}) {
    const [question, ask] = useState('');
    const [history, save] = useState<Message[]>([]);
    const [status, report] = useState('');
    const [answer, show] = useState('');
    const current = useRef<AbortController | null>(null);
    const [running, busy] = useState(false);
    useEffect(()=>()=>{current.current?.abort();},[]);
    async function send(){
        const text=question.trim();
        if(!text || current.current) return;
        const active = new AbortController();
        current.current=active;
        const signal=active.signal;
        const messages:Message[]=[...history,{role:'user',content:text}];
        let responseText='';
        function render(value:string){signal.throwIfAborted();responseText=value;show(value);}
        busy(true); report('Preparing reply…'); show('');
        try {
            const {visitorView}=await import('../../../../frontagent/src/visitor-view');
            const view=visitorView('preview',views||undefined,text);
            signal.throwIfAborted();
            if(view) render(view.display?view.title+' · '+view.value:view.error);
            else if(docker){
                const {streamChatCompletion}=await import('../../../../frontagent/src/chat-stream');
                const response=await fetch('/api/edge-workspace-models/chat',{method:'POST',signal,credentials:'same-origin',
                    headers:{'Content-Type':'application/json'},body:JSON.stringify({visitorPreview:{
                        instructions,clock,policy,messages,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
                    }})});
                if(!response.ok) throw Error('Preview unavailable');
                await streamChatCompletion(response,signal,render);
            }else{
                const sdk=await import('../../../../frontagent/src/index');
                signal.throwIfAborted();
                const agent=sdk.createFrontagent({model,policy,tools:clock?[sdk.clockTool]:[]});
                try {
                    await agent.generate([{role:'system',content:instructions},...messages],signal,render,report,text);
                } finally { await agent.close(); }
            }
            signal.throwIfAborted();
            if (!responseText.trim()) throw Error('Empty response');
            save([...messages,{role:'assistant' as const,content:responseText}].slice(-28));
            show(''); ask(''); report('');
        } catch {
            show(''); report(signal.aborted?'Stopped.':docker?'Check the hosted model and visitor settings.':'Check model availability, storage and the turn deadline.');
        } finally {current.current=null;busy(false);}
    }
    return <aside className="space-y-2 rounded-lg border bg-muted/20 p-3 text-sm" aria-label="Test visitor draft">
        <p className="font-medium">Test visitor draft</p>
        <p className="text-xs text-muted-foreground">{docker?'Uses the connected Docker model.':'First use may download this browser model.'} Changes reset the chat. No published agent, personal notes or workspace tools are used.</p>
        {history.map((m,i)=><p className="whitespace-pre-wrap break-words" key={i}><b>{m.role==='user'?'You':'Agent'} </b>{m.content}</p>)}
        <p className="whitespace-pre-wrap break-words">{answer}</p><div role="status">{status}</div>
        <textarea className="w-full rounded border bg-background p-2" placeholder="Try a visitor question" aria-label="Visitor test message"
            value={question} disabled={running} onChange={e=>ask(e.target.value)} maxLength={3000}/>
        {running?<Button type="button" onClick={()=>current.current?.abort()}>Stop</Button>:
            <Button type="button" disabled={!question.trim()} onClick={send}>Send test</Button>}
    </aside>;
}
