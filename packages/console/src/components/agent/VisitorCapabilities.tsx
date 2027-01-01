import { useState, type ReactNode } from 'react';
import { BookOpen, Wrench, ChevronDown, Plus, Trash2 } from 'lucide-react';
import type { VisitorPolicy, PublicEntry } from '@frontbase/agent/control-plane';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type PolicyProps = { policy: VisitorPolicy; change: (policy: VisitorPolicy)=>void };

export function visitorRegistry(policy:VisitorPolicy,clock:boolean) {
    return {
        skills: policy.skills.map((s,i)=>({...s,id:String(i)})),
        tools: [clock && 'local_date',policy.calculator && 'calculator',!!policy.answers.length && 'public_answers']
            .flatMap(name=>name?[{name,label:name,description:name,write:false}]:[]),
    };
}


function Entries({ items, change, kind }: { items: PublicEntry[]; change: (items: PublicEntry[]) => void; kind: 'skill' | 'answer' }) {
    function edit(index: number, patch: Partial<PublicEntry>) {
        change(items.map((item, i) => index === i ? {...item, ...patch} : item));
    }
    return <div className="space-y-2">
        {items.map((item,i) => <div className="space-y-2 rounded-md border p-3" key={i}>
            <div className="flex items-center gap-2">
                <Input aria-label={kind+' name '+(i+1)} value={item.name} maxLength={80}
                    placeholder={kind==='skill'?'Skill name':'Question or topic'} onChange={e=>edit(i,{name:e.target.value})}/>
                <Button variant="ghost" size="icon" type="button" aria-label={'Remove '+kind+' '+(i+1)}
                    onClick={()=>change(items.filter((_,n)=>n!==i))}><Trash2 className="size-4"/></Button>
            </div>
            <textarea aria-label={kind+' content '+(i+1)} rows={3} maxLength={600} value={item.description}
                className="w-full rounded-md border bg-background p-2" placeholder={kind==='skill'?'Instructions for this skill':'Published answer'}
                onChange={e=>edit(i,{description:e.target.value})}/>
        </div>)}
        <Button type="button" variant="outline" size="sm" disabled={items.length>=12}
            onClick={()=>change([...items,{name:'',description:''}])}><Plus className="mr-1 size-4"/>Add {kind}</Button>
    </div>;
}

export function VisitorMemory({policy,change,docker}:PolicyProps & {docker:boolean}) {
    const {context}=policy;
    return <section className="space-y-3 rounded-lg border p-4 text-sm">
        <h4 className="font-semibold">Visitor conversation</h4>
        <label className="block">Previous exchanges
            <Input type="number" min={0} max={14} value={context.historyTurns}
                onChange={e=>change({...policy,context:{...context,historyTurns:Number(e.target.value)}})}/></label>
        {docker ? <p className="text-muted-foreground">Device notes stay off for hosted visitor chat.</p> :
            <label className="block"><input type="checkbox" checked={!!context.notes}
                onChange={e=>change({...policy,context:{...context,notes:e.target.checked}})}/> Include the visitor’s saved note in browser chat</label>}
        <p className="text-xs text-muted-foreground">Workspace roles, screen data and private memories stay outside visitor chat.</p>
        <p className="text-xs text-muted-foreground">These settings limit what the model receives. They do not delete saved conversations or notes.</p>
    </section>;
}

export function VisitorKnowledge({policy,change}:PolicyProps) {
    const answers=policy.answers;
    return <section className="space-y-3 rounded-lg border p-4 text-sm">
        <h4 className="font-medium">Public answer lookup</h4>
        <p className="text-xs text-muted-foreground">Add public topics and answers the agent can look up by keyword. Every entry is visible to visitors. For similar titles, such as North returns and South returns, ask visitors to specify which one.</p>
        <Entries items={answers} kind="answer" change={answers=>change({...policy,answers})}/>
        <p className="text-xs text-muted-foreground">Lookup is available for Smart and Tool loop when multiple model passes are allowed.</p>
    </section>;
}

export function VisitorCapabilities({policy,clock,views,change,flags,openKnowledge}:PolicyProps & {
    clock: boolean; views: boolean; openKnowledge:()=>void;
    flags:(flags:{visitor_clock?:boolean;visitor_views?:boolean})=>void;
}) {
    const {loop,skills,answers}=policy;
    const [open, setOpen] = useState('');
    const registry=visitorRegistry(policy,clock);
    const group = (name:string, Icon:typeof Wrench, hint:string, controls:ReactNode) =>
        <section className="rounded-lg border">
            <button type="button" aria-label={name} aria-expanded={open===name} onClick={()=>setOpen(open===name?'':name)}
                className="flex w-full items-center gap-2 p-3 text-left font-medium hover:bg-muted/50">
                <Icon className="size-4"/>{name}<span className="ml-auto text-xs font-normal text-muted-foreground">{hint}</span><ChevronDown className={open===name?"size-4 rotate-180":"size-4"}/>
            </button>
            {open===name && <div className="space-y-3 border-t p-3">{controls}</div>}
        </section>;
    return <div className="space-y-2 text-sm">
        {group('Tools',Wrench,registry.tools.length+' selected',<>
            <p className="text-xs text-muted-foreground">Read only. Visitors cannot query private records, run code or use your MCP connections.</p>
            {(loop.mode==='direct'||loop.maxModelPasses===1) && <p>Tool calls are disabled by the current loop.</p>}
            <label className="block"><input type="checkbox" checked={clock} onChange={e=>flags({visitor_clock:e.target.checked})}/> Allow device date and time tool</label>
            <label className="block"><input type="checkbox" checked={policy.calculator} onChange={e=>change({...policy,calculator:e.target.checked})}/> Integer calculator</label>
            <label className="block"><input type="checkbox" checked={views} onChange={e=>flags({visitor_views:e.target.checked})}/> Allow tables and bar charts from visitor-supplied rows</label>
            <Button type="button" size="sm" variant="outline" onClick={openKnowledge}>
                Public answer lookup · {answers.length} answers
            </Button>
        </>)}
        {group('Skills',BookOpen,skills.length+' configured',<>
            <p className="text-xs text-muted-foreground">Public skills add instructions to the prompt. They grant no additional permissions.</p>
            <Entries items={skills} kind="skill" change={skills=>change({...policy,skills})}/>
        </>)}
    </div>;
}
