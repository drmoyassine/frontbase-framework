import { type MemoryPreset, type WorkspaceContext } from '@frontbase/agent/control-plane';

type Props={ context?:WorkspaceContext; onChange:(context:WorkspaceContext)=>void };
const field='grid min-w-0 gap-1 text-sm';
const input='min-w-0 w-full rounded-md border bg-background px-2 py-1.5 text-sm';

export function MemorySettings({context={},onChange}:Props){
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
                <p className="text-xs text-muted-foreground">The app must connect this space and confirm access for both the person and the agent. Linked chat uses one approved reference per online question. Tools, files and saved chats are off. Enter identifiers only.</p>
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
