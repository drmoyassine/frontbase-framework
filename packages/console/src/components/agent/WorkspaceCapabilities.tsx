import { lazy, Suspense, useState, type Ref } from 'react';
import { ScreenCheck } from './ScreenCheckControl';
import type { WorkspaceContext } from '@frontbase/agent/control-plane';
import { PanelsTopLeft, BookOpen, ChevronDown, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';

const McpServersManager = lazy(async () => ({
    default: (await import('@/modules/admin/components/McpServersManager')).McpServersManager,
}));

type Props = {
    visible?: boolean;
    registry: WorkspaceAgentProfile;
    context?: WorkspaceContext;
    onContext: (context: WorkspaceContext) => void;
    tools: string[];
    skills: string[];
    published: string[];
    onTools: (tools: string[]) => void;
    onSkills: (skills: string[]) => void;
    toolsRef: Ref<HTMLDetailsElement>;
    openLoop: () => void;
};

const summary = 'flex min-h-12 cursor-pointer items-center gap-2 px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden';
const item = 'flex min-h-10 cursor-pointer items-start gap-2 border-t py-2 text-sm hover:bg-muted/30';
const toggle = (items: string[], id: string) => items.includes(id) ? items.filter(x => x !== id) : [...items, id];

export function WorkspaceCapabilities({ visible = true, registry, context, onContext, tools, skills, published, onTools, onSkills, toolsRef, openLoop }: Props) {
    const [showContext,setShowContext]=useState(false);
    const [query, setQuery] = useState('');
    const [manage, setManage] = useState(false);
    const groups = [
        { name: 'Device', matches: (id: string) => id === 'local_date' },
        { name: 'Workspace', matches: (id: string) => id !== 'local_date' && !id.startsWith('mcp:') },
        { name: 'MCP', matches: (id: string) => id.startsWith('mcp:') },
    ];
    const matches = registry.tools.filter(t => [t.name, t.label, t.description].join(' ').toLowerCase().includes(query.toLowerCase().trim()));
    const missing = tools.filter(id => !registry.tools.some(t => t.name === id));
    const missingSkills = skills.filter(id => !registry.skills.some(s => s.id === id));
    return <>
        <details className="group rounded-lg border bg-background" onToggle={e=>setShowContext(e.currentTarget.open)}>
            <summary className={summary}><PanelsTopLeft className="size-4" />Live context
                <span className="ml-auto text-xs font-normal text-muted-foreground">{context?.historyTurns === undefined ? 'Chat history' : context.historyTurns + ' prior turns'}</span>
                <ChevronDown className="size-4 group-open:rotate-180" />
            </summary>
            <div className="space-y-2 px-3 pb-3">
                <label className={item}><input type="checkbox" className="mt-1" checked={!!context?.role}
                    onChange={e => onContext({ ...context, role: e.target.checked })} />Workspace role</label>
                <label className={item}><input type="checkbox" className="mt-1" checked={!!context?.screen}
                    onChange={e => onContext({ ...context, screen: e.target.checked })} />Current screen name</label>
                <p className="text-xs text-muted-foreground">Only the selected labels go to the model. No URLs or identifying account details are included.</p>
                {visible && showContext && context?.screen && <ScreenCheck />}
                <label className="grid gap-1 text-sm">Conversation history
                    <select className="rounded-md border bg-background p-2" value={context?.historyTurns ?? ''}
                        onChange={e => {
                            const next = { ...context };
                            if (e.target.value === '') delete next.historyTurns;
                            else next.historyTurns = Number(e.target.value);
                            onContext(next);
                        }}>
                        <option value="">All available turns</option>
                        <option value="0">Only this message</option>
                        {[1, 2, 4, 8, 16, 32].map(amount => <option key={amount} value={amount}>Last {amount} {amount === 1 ? 'turn' : 'turns'}</option>)}
                    </select>
                </label>
                <p className="text-xs text-muted-foreground">This limits the history sent with each request. Your chat stays on screen.</p>
                <label className={item}><input type="checkbox" className="mt-1" checked={!!context?.compact}
                    onChange={e=>onContext({...context,compact:e.target.checked})} />Shorten long text chats to reserve room for the reply</label>
                {context?.compact && <label className="grid gap-1 text-sm">Text budget before shortening
                    <select className="rounded-md border bg-background p-2" value={context.budget ?? 4096}
                        onChange={e=>onContext({...context,budget:Number(e.target.value)})}>
                        {[4,8,16,32].map(n=><option key={n} value={n*1024}>{n}K</option>)}
                    </select>
                    <span className="text-xs text-muted-foreground">Estimated conservatively from UTF-8 size. Keep within the model window. Image turns retain full context.</span>
                </label>}
                <fieldset className="space-y-2 rounded-md border p-3">
                    <legend className="px-1 text-sm font-medium">Look up on this device</legend>
                    {([['notes','My notes'],['pages','Saved page names'],['savedViews','Saved view titles'],['components','Builder components']] as const).map(([key,label]) =>
                        <label key={key} className={item}><input type="checkbox" checked={!!context?.[key]}
                            onChange={e=>onContext({...context,[key]:e.target.checked})} />{label}</label>)}
                    {(context?.notes || context?.pages || context?.savedViews || context?.components) &&
                        <div className="flex flex-wrap gap-3 py-2 text-sm">
                            <label className="grid gap-1">Maximum matches
                                <select className="rounded border bg-background p-2" value={context.referenceLimit ?? 8}
                                    onChange={e=>onContext({...context,referenceLimit:Number(e.target.value)})}>
                                    {[1,2,3,4,5,6,7,8].map(n=><option key={n}>{n}</option>)}
                                </select>
                            </label>
                            <label className="grid gap-1">Place references
                                <select className="rounded border bg-background p-2" value={context.referencePosition ?? 'after'}
                                    onChange={e=>onContext({...context,referencePosition:e.target.value==='before'?'before':'after'})}>
                                    <option value="before">Before the question</option>
                                    <option value="after">After the question</option>
                                </select>
                            </label>
                        </div>}
                    <p className="text-xs text-muted-foreground">Browser agents can read relevant matches from the offline workspace. Turns with local references run without tools. These lookups stay off for hosted models.</p>
                </fieldset>
            </div>
        </details>
        <details ref={toolsRef} className="group rounded-lg border bg-background">
            <summary className={summary}><Wrench className="size-4" />Tools
                <span className="ml-auto text-xs font-normal text-muted-foreground">{tools.length} selected</span>
                <ChevronDown className="size-4 group-open:rotate-180" />
            </summary>
            <div className="space-y-3 px-3 pb-3">
                <p className="text-xs text-muted-foreground">A draft can only run tools already granted in the published profile. Browser actions that change workspace data require confirmation.</p>
                <Button type="button" variant="outline" size="sm" aria-expanded={manage}
                    onClick={() => setManage(value => !value)}>
                    {manage ? 'Close MCP settings' : 'Manage MCP integrations'}
                </Button>
                {manage && <div className="rounded-md border p-3">
                    <Suspense fallback={<p role="status">Loading integrations…</p>}>
                        <McpServersManager />
                    </Suspense>
                </div>}
                <div className="flex flex-wrap items-center gap-2">
                    <Input type="search" aria-label="Filter tools" placeholder="Filter tools" className="h-8 min-w-28 flex-1"
                        value={query} onChange={e => setQuery(e.target.value)} />
                    <Button type="button" variant="outline" size="sm" onClick={() =>
                        onTools(tools.filter(id => registry.tools.some(t => t.name === id && t.write === false)))}>
                        Remove writes
                    </Button>
                    <Button type="button" variant="outline" size="sm" disabled={!tools.length} onClick={() => onTools([])}>Clear</Button>
                </div>
                {groups.map(group => {
                    const choices = matches.filter(t => group.matches(t.name));
                    if (!choices.length) return null;
                    return <fieldset className="min-w-0" key={group.name}><legend className="mb-1 font-medium">{group.name}</legend>
                        {choices.map(t => <label key={t.name} className={item}>
                            <input type="checkbox" name="tools" value={t.name} aria-label={t.label + (t.write ? ' (write)' : '')}
                                checked={tools.includes(t.name)} className="mt-1 shrink-0" onChange={() => onTools(toggle(tools, t.name))} />
                            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t.label}
                                <span className="block text-xs text-muted-foreground">{t.description}</span>
                            </span>
                            <span className="text-xs text-muted-foreground">{t.write ? 'Write' : 'Read'}
                                {tools.includes(t.name) && !published.includes(t.name) && <span className="block">Draft only</span>}
                            </span>
                        </label>)}
                    </fieldset>;
                })}
                {!matches.length && <p className="text-sm text-muted-foreground">No matching tools.</p>}
                {missing.map(id => <label className={item} key={id}>
                    <input type="checkbox" checked onChange={() => onTools(toggle(tools, id))} />
                    <span className="break-all">{id} · unavailable</span>
                </label>)}
                <Button type="button" variant="link" className="h-auto p-0" onClick={openLoop}>Calling method and turn limits</Button>
            </div>
        </details>
        <details className="group rounded-lg border bg-background">
            <summary className={summary}><BookOpen className="size-4" />Skills
                <span className="ml-auto text-xs font-normal text-muted-foreground">{skills.length} selected</span>
                <ChevronDown className="size-4 group-open:rotate-180" />
            </summary>
            <div className="px-3 pb-3">
                <p className="pb-2 text-xs text-muted-foreground">Selected skill guidance follows the instructions in the prompt.</p>
                {registry.skills.map(skill => <label key={skill.id} className={item}>
                    <input name="skills" type="checkbox" className="mt-1" value={skill.id} aria-label={skill.name}
                        checked={skills.includes(skill.id)} onChange={() => onSkills(toggle(skills, skill.id))} />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{skill.name}<span className="block text-xs text-muted-foreground">{skill.description}</span></span>
                </label>)}
                {missingSkills.map(id => <label className={item} key={id}>
                    <input type="checkbox" checked onChange={() => onSkills(toggle(skills, id))} />
                    <span className="break-all">{id} · unavailable</span>
                </label>)}
                {!registry.skills.length && <p className="text-sm text-muted-foreground">No configured workspace skills.</p>}
            </div>
        </details>
    </>;
}
