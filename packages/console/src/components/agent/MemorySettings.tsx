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
    const request = useRef<AbortController | null>(null);
    useEffect(() => () => request.current?.abort(), []);
    async function check() {
        if (!navigator.onLine) {
            setStatus('Reconnect to verify access. Linked chat needs a live connection.');
            return;
        }
        const controller = new AbortController();
        request.current = controller;
        setChecking(true);
        setStatus('');
        try {
            const result = await modelRequest<{revision: string}>(modelApi + '/linked-memory?check=1', {
                signal: controller.signal, cache: 'no-store',
            });
            if (!controller.signal.aborted) setStatus(result.revision === String(revision)
                ? 'The published agent can read one approved reference in this browser.'
                : 'The published revision changed. Reload before checking again.');
        } catch {
            if (!controller.signal.aborted) setStatus('No approved reference available. Check your connection or ask the app administrator to verify the record, field and grants for this revision.');
        } finally {
            if (!controller.signal.aborted) setChecking(false);
        }
    }
    return <div className="space-y-1">
        <Button type="button" variant="outline" size="sm" disabled={checking} onClick={check}>
            {checking ? 'Checking…' : 'Check browser access'}
        </Button>
        <p role="status" className="text-xs">{status}</p>
    </div>;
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
                <div className="grid gap-3 sm:grid-cols-2">
                    {edit('space','Memory space',m.space)}
                    {m.preset==='shared'?edit('audience','Group ID',m.audience):<>
                        {edit('source','Data source ID',m.source)}
                        {edit('entity','Record type',m.entity)}
                    </>}
                </div>
                <p className="text-xs text-muted-foreground">The app must connect this space and confirm access for both the person and the agent. Linked chat uses one approved reference per online question. Tools, files and saved chats are off. Enter identifiers only. To check Docker or remote access, select the runtime and open Memory explorer in chat.</p>
                {published ? <CheckAssignment key={published} revision={published} /> :
                    <p className="text-xs text-muted-foreground">Publish these settings to check browser access.</p>}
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
