import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { modelApi, modelRequest } from './workspaceModels';
import { type MemoryPreset, type WorkspaceContext } from '@frontbase/agent/control-plane';

type Props={ context?:WorkspaceContext; onChange:(context:WorkspaceContext)=>void };
const field='grid min-w-0 gap-1 text-sm';
const input='min-w-0 w-full rounded-md border bg-background px-2 py-1.5 text-sm';

function CheckAssignment({ revision }: { revision: number }) {
    const [status, setStatus] = useState('');
    const [checking, setChecking] = useState(false);
    const [runtime,setRuntime]=useState('Browser');
    const request = useRef<AbortController | null>(null);
    useEffect(() => {
        const disconnected=()=>{
            request.current?.abort();
            setChecking(false);
            setStatus('Reconnect to verify access. Linked chat needs a live connection.');
        };
        window.addEventListener('offline',disconnected);
        return ()=>{request.current?.abort();window.removeEventListener('offline',disconnected)};
    }, []);
    async function check() {
        if (!navigator.onLine) {
            setStatus('Reconnect to verify access. Linked chat needs a live connection.');
            return;
        }
        const controller = new AbortController();
        request.current?.abort();
        request.current = controller;
        setChecking(true);
        setStatus('');
        try {
            const suffix=runtime==='Browser'?'':'&destination='+runtime.toLowerCase();
            const result = await modelRequest<{revision: string}>(modelApi + '/linked-memory?check=1'+suffix, {
                signal: controller.signal, cache: 'no-store',
            });
            if (!controller.signal.aborted) setStatus(result.revision === String(revision)
                ? 'The published agent can read one approved reference '+(runtime==='Browser'?'in this browser.':'with '+runtime+' inference.')
                : 'The published revision changed. Reload before checking again.');
        } catch {
            if (!controller.signal.aborted) setStatus('No approved reference available. Check your connection or ask the app administrator to verify the record, field and grants for this revision.');
        } finally {
            if (!controller.signal.aborted) setChecking(false);
        }
    }
    return <fieldset className="space-y-2 border-t pt-2">
        <legend className="pr-2 font-medium">Published access · revision {revision}</legend>
        <div className="flex flex-wrap items-end gap-2">
            <label className={field}>Destination
                <select className={input} value={runtime} onChange={event=>{
                    request.current?.abort();setRuntime(event.target.value);setStatus('');setChecking(false);
                }}>
                    {['Browser','Docker','Remote'].map(name=><option key={name}>{name}</option>)}
                </select>
            </label>
            <Button type="button" variant="outline" size="sm" disabled={checking} onClick={check}>
                {checking ? 'Checking…' : 'Check '+runtime.toLowerCase()+' access'}
            </Button>
        </div>
        <p className="text-xs text-muted-foreground">Checks both permissions without sending a prompt to the model.</p>
        <p role="status" className="text-xs">{status}</p>
    </fieldset>;
}

type Choice={name:string;policy?:string;preset:MemoryPreset};
function Connections({value,pick,children}:{value:MemoryPreset;pick:(m:MemoryPreset)=>void;children:React.ReactNode}){
    const [choices,setChoices]=useState<Choice[]>();
    const [manual,setManual]=useState(false);
    const [attempt,retry]=useState(0);
    useEffect(()=>{
        const controller=new AbortController();
        const clear=()=>{controller.abort();setChoices([])};
        setChoices(undefined);
        if(!navigator.onLine)clear();
        else void modelRequest<{choices:Choice[]}>(modelApi+'/linked-memory?choices=1',{
            signal:controller.signal,cache:'no-store',
        }).then(({choices})=>{
            if(!controller.signal.aborted)setChoices(choices.filter(c=>c.preset.preset===value.preset));
        }).catch(clear);
        window.addEventListener('offline',clear);
        return ()=>{controller.abort();window.removeEventListener('offline',clear)};
    },[value.preset,attempt]);
    const current=choices?.findIndex(({preset:p})=>p.space===value.space && (
        p.preset==='record'&&value.preset==='record'&&p.source===value.source&&p.entity===value.entity ||
        p.preset==='shared'&&value.preset==='shared'&&p.audience===value.audience))??-1;
    return <fieldset className="min-w-0 space-y-2">
        <legend className="font-medium">{value.preset==='shared'?'Shared group':'Current record'}</legend>
        {choices?.length?<label className={field}>App connection
            <select className={input} value={manual?'-1':String(current)} onChange={e=>{
                const index=Number(e.target.value);
                setManual(index===-1);
                if(index>=0)pick(choices[index].preset);
            }}>
                <option value="-1">Enter identifiers</option>
                {choices.map(({name,policy},i)=><option key={i} value={i}>{name}{policy?' · '+policy:''}</option>)}
            </select>
        </label>:<p className="text-xs text-muted-foreground">{choices===undefined?'Looking for app connections…':<>
            No named connections available. Ask the app administrator for the identifiers or
            {' '}<button type="button" className="underline" onClick={()=>retry(attempt+1)}>check again</button>.
        </>}</p>}
        {(manual||current<0)&&<div className="grid gap-3 sm:grid-cols-2">{children}</div>}
        <p className="text-xs text-muted-foreground">Only assigned {value.preset==='record'?'people':'group members'} and approved agents can use this reference.
            The app verifies both grants online. Linked replies use one field and your current question. Tools, files and chat history stay off.</p>
    </fieldset>;
}

export function MemorySettings({context={},onChange,published}:Props & {published?:number|null}){
    const m:MemoryPreset=context.memory??{preset:'personal',space:'default'};
    const select=(mode:string)=>{
        const space=m.space;
        const memory:MemoryPreset=mode==='record'?{space,preset:'record',source:'',entity:''}
            :mode==='shared'?{space,preset:'shared',audience:''}:{space,preset:'personal'};
        onChange({...context,memory,notes:false});
    };
    const edit=(name:string,label:string,value:string)=><label className={field}>{label}
        <input className={input} required pattern="[A-Za-z0-9_][A-Za-z0-9_.:\-]*" maxLength={200} value={value}
            onChange={e=>onChange({...context,memory:{...m,[name]:e.target.value}})}/>
    </label>;
    return <details className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer font-medium">Memory · {m.preset==='record'?'Current record':m.preset==='shared'?'Shared group':'Personal'}</summary>
        <div className="mt-3 space-y-3">
            <label className={field}>Who can use this memory?
                <select className={input} value={m.preset} onChange={e=>select(e.target.value)}>
                    <option value="personal">Personal</option>
                    <option value="record">People assigned to this record</option>
                    <option value="shared">Members of a group</option>
                </select>
            </label>
            {m.preset==='personal'?<p>Personal notes stay with their author. Choose My notes in Prompt to use them in browser replies.</p>:<>
                <Connections key={m.preset} value={m} pick={memory=>onChange({...context,memory,notes:false})}>
                    {edit('space','Memory space',m.space)}
                    {m.preset==='shared'?edit('audience','Group ID',m.audience):<>
                        {edit('source','Data source ID',m.source)}
                        {edit('entity','Record type',m.entity)}
                    </>}
                </Connections>
                {published ? <CheckAssignment key={published} revision={published} /> :
                    <p className="text-xs text-muted-foreground">Publish these settings to check permissions.</p>}
            </>}
            {m.preset==='personal'&&<>
            <label className="flex items-center gap-2">
                <input type="checkbox" checked={context.saveChats!==false} onChange={e=>onChange({...context,saveChats:e.target.checked})}/>
                Save chats and sync to my account
            </label>
            <p className="text-xs text-muted-foreground">When off, new messages last until you close the chat. Existing saved chats stay in your account. Notes sync separately.</p>
            <label className="flex items-center gap-2">
                <input type="checkbox" checked={context.capture!=='off'} onChange={e=>onChange({...context,capture:e.target.checked?'manual':'off'})}/>
                Allow manual notes in this chat
            </label>
            <p className="text-xs text-muted-foreground">This controls new personal notes and edits. Existing chats and notes stay available to their owner.</p></>}
        </div>
    </details>;
}

export function MemoryLoop({context={},onChange}:Props){
    if (context.memory && context.memory.preset!=='personal') {
        return <p className="rounded-lg border p-3 text-sm text-muted-foreground">
            Linked memory uses the current question and one approved reference. Earlier messages stay out of the context.
        </p>;
    }
    return <details className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer font-medium">Manage memory</summary>
        <div className="mt-3 grid gap-3">
            <label className="flex items-center gap-2"><input type="checkbox" checked={context.working!==false}
                onChange={e=>onChange({...context,working:e.target.checked})}/>Keep track of the current goal and corrections</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={context.compact!==false}
                onChange={e=>onChange({...context,compact:e.target.checked})}/>Shorten context at 60% of the window</label>
            <p className="text-xs text-muted-foreground">The agent uses only the history allowed in Prompt. Input always stops at 75%. Adjust section budgets in Settings.</p>
        </div>
    </details>;
}
