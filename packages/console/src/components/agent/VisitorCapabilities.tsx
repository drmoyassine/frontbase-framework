import { useState } from 'react';
import { Clock, BookOpen, Wrench, Plus, Trash2 } from 'lucide-react';
import type { VisitorPolicy, PublicEntry } from '@frontbase/agent/control-plane';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { WorkspacePromptOrder } from './WorkspacePromptOrder';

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

export function VisitorCapabilities({policy, instructions, clock, views, change, flags}:{
    policy: VisitorPolicy; instructions: string; clock: boolean; views: boolean;
    change: (policy: VisitorPolicy)=>void; flags:(flags:{visitor_clock?:boolean;visitor_views?:boolean})=>void;
}) {
    const { context, loop, skills, answers } = policy;
    const [open, setOpen] = useState('');
    const registry = {
        skills: skills.map((s,i)=>({...s,id:String(i)})),
        tools: [clock && 'local_date', policy.calculator && 'calculator', !!answers.length && 'public_answers']
            .flatMap(name=>name?[{name,label:name,description:name,write:false}]:[]),
    };
    const group = (name:string, Icon:typeof Clock, hint:string, controls:React.ReactNode) =>
        <section className="rounded-lg border">
            <button type="button" aria-label={name} aria-expanded={open===name} onClick={()=>setOpen(open===name?'':name)}
                className="flex w-full items-center gap-2 p-3 text-left font-medium hover:bg-muted/50">
                <Icon className="size-4"/>{name}<span className="ml-auto text-xs font-normal text-muted-foreground">{hint}</span>
            </button>
            {open===name && <div className="space-y-3 border-t p-3">{controls}</div>}
        </section>;
    return <div className="space-y-2 text-sm">
        {group('Live context',Clock,context.historyTurns+' previous exchanges',<>
            <label className="block">Previous exchanges
                <Input type="number" min={0} max={14} value={context.historyTurns}
                    onChange={e=>change({...policy,context:{...context,historyTurns:Number(e.target.value)}})}/></label>
            <label className="block"><input type="checkbox" checked={!!context.notes}
                onChange={e=>change({...policy,context:{...context,notes:e.target.checked}})}/> Include the visitor’s saved note in browser chat</label>
            <p className="text-xs text-muted-foreground">Workspace roles, screen data and private memories stay outside visitor chat.</p>
        </>)}
        {group('Tools',Wrench,registry.tools.length+' selected',<>
            <p className="text-xs text-muted-foreground">Read only. Visitors cannot query private records, run code or use your MCP connections.</p>
            {(loop.mode==='direct'||loop.maxModelPasses===1) && <p>Tool calls are disabled by the current loop.</p>}
            <label className="block"><input type="checkbox" checked={clock} onChange={e=>flags({visitor_clock:e.target.checked})}/> Allow device date and time tool</label>
            <label className="block"><input type="checkbox" checked={policy.calculator} onChange={e=>change({...policy,calculator:e.target.checked})}/> Integer calculator</label>
            <label className="block"><input type="checkbox" checked={views} onChange={e=>flags({visitor_views:e.target.checked})}/> Allow tables and bar charts from visitor-supplied rows</label>
            <h4 className="font-medium">Public answer lookup</h4>
            <p className="text-xs text-muted-foreground">Add public topics and answers the agent can look up by keyword. Every entry is visible to visitors.</p>
            <Entries items={answers} kind="answer" change={answers=>change({...policy,answers})}/>
        </>)}
        {group('Skills',BookOpen,skills.length+' configured',<>
            <p className="text-xs text-muted-foreground">Public skills add instructions to the prompt. They grant no additional permissions.</p>
            <label className="block">Include skills <select className="rounded border bg-background p-1" value={loop.skillMode??'always'}
                onChange={e=>change({...policy,loop:{...loop,skillMode:e.target.value as typeof loop.skillMode}})}>
                <option value="always">Always</option><option value="relevant">When relevant</option><option value="off">Off</option></select></label>
            <Entries items={skills} kind="skill" change={skills=>change({...policy,skills})}/>
        </>)}
        <WorkspacePromptOrder visitor profile={{name:'Visitor',systemPrompt:instructions,loop,context,
            tools:registry.tools.map(t=>t.name),skills:registry.skills.map(s=>s.id)}} registry={registry}
            updateLoop={loop=>change({...policy,loop})}/>
    </div>;
}
