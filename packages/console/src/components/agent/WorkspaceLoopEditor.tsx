import { lazy, Suspense, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, Brain, CheckCheck, ListChecks, MessageSquare, ShieldCheck, Timer, Wrench, type LucideIcon } from 'lucide-react';
import { workspaceLimits, KERNEL_MAX_TOOL_STEPS, graphPolicyError, WORKSPACE_DEFAULT_TOOL_CALLS, WORKSPACE_MAX_TOOL_CALLS, WORKSPACE_MAX_TURN_MS, type LoopSettings } from '@frontbase/agent/control-plane';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const FallbackModels = lazy(() => import('./WorkspaceFallbackModels'));
const BranchEditor = lazy(() => import('./BranchEditor'));
const steps = {
    context: { name: 'Receive message', icon: MessageSquare, help: 'The agent gets the message, conversation and prompt. Skills add guidance when enabled.' },
    model: { name: 'Model decides', icon: Brain, help: 'The model can reply, ask a question or request an available tool. It decides again after receiving a tool result.' },
    access: { name: 'Check access', icon: ShieldCheck, help: 'A tool must be allowed for this agent and caller. A draft cannot grant itself access to an unpublished tool.' },
    denied: { name: 'Withhold', icon: ShieldCheck, help: 'Denied or unapproved operations do not execute. The agent can report the limitation or ask for clarification.' },
    tool: { name: 'Run tool', icon: Wrench, help: 'Only allowed requests run. Workspace changes require review. Visitors cannot make changes.' },
    result: { name: 'Review result', icon: ListChecks, help: 'The result goes back to the model as data. It can use the result to answer or request another allowed tool.' },
    reply: { name: 'Reply or clarify', icon: CheckCheck, help: 'A final answer or a question ends this turn. Your next message starts a new turn.' },
    stop: { name: 'At limit', icon: Timer, help: 'The call limit blocks additional tools. The model may still answer from completed results. The deadline stops the whole turn.' },
} satisfies Record<string, { name: string; icon: LucideIcon; help: string }>;
type Step = keyof typeof steps;
type Props = {
    visitor?: boolean;
    loop: LoopSettings | undefined;
    updateLoop: (change: LoopSettings) => void;
    toolCount: number;
    openTools: () => void;
    openSettings: () => void;
    replay?:import('./workspaceTestTrace').FlowReplay;
    activeStep?: Exclude<Step, 'denied'>;
};

// Validate the draft even if the editor has switched away from this tab.
export function workspaceLoopError(loop?: LoopSettings): string {
    return graphPolicyError(loop ?? {});
}

export function WorkspaceLoopEditor({ visitor, loop, updateLoop, toolCount, openTools, openSettings, activeStep, replay }: Props) {
    const [branches, setBranches] = useState(false);
    const [selected, select] = useState<Step>('model');
    const calculationHelp = useId();
    const description = useId();
    const passInput = useRef<HTMLInputElement>(null);
    const deadlineInput = useRef<HTMLInputElement>(null);
    const limitsHelp = useId();
    const preset = loop?.mode ?? 'smart';
    const onePass = preset === 'direct' || loop?.maxModelPasses === 1;
    // Show the configured loop even when no tool has been granted yet.
    const showTools = !onePass;
    const canCallTools = showTools && toolCount > 0;
    const focus = !showTools && ['access', 'denied', 'tool', 'result', 'stop'].includes(selected) ? 'model' : selected;
    const limits=workspaceLimits(loop);
    const calls = loop?.maxToolSteps ?? WORKSPACE_DEFAULT_TOOL_CALLS;
    const toolLabel = toolCount + (toolCount === 1 ? ' tool' : ' tools');
    const callLabel = calls + (calls === 1 ? ' call' : ' calls') + ' max';
    const modes = { auto: 'Automatic', native: 'Native', text: 'Text' } as const;
    const mode = loop?.toolCalling ?? 'auto';
    const error = workspaceLoopError(loop);

    function node(id: Step, row: number, subtitle: string, side = false) {
        const { icon: Icon, name } = steps[id];
        const current = activeStep === id;
        return <div className="relative flex min-w-0 items-stretch py-3" style={{ gridColumn: side ? 4 : 2, gridRow: row }}>
            {side && <ArrowRight aria-hidden className="absolute right-full top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />}
            <button type="button" aria-pressed={focus === id} aria-current={current ? 'step' : undefined}
                aria-controls={description} onClick={() => select(id)}
                className={cn('flex min-h-12 w-full min-w-0 items-center gap-x-2 rounded-lg border bg-background px-2 py-1.5 text-left text-sm shadow-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    focus === id && 'border-primary bg-accent text-accent-foreground',
                    current && 'ring-2 ring-primary ring-offset-2 ring-offset-background')}>
                <Icon aria-hidden className={cn('size-4 shrink-0 text-muted-foreground', side && 'hidden', focus === id && 'text-primary')} />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span className="block font-medium">{name}</span>
                    <span className="block text-xs text-muted-foreground">{subtitle}</span>
                </span>
            </button>
            {!side && row < (showTools ? 5 : 2) && <span aria-hidden className="absolute left-1/2 top-full z-10 flex -translate-x-1/2 -translate-y-1/2 items-center text-muted-foreground">
                <ArrowDown className="size-4" />
                {id === 'model' && <span className="absolute left-full whitespace-nowrap text-xs">Tool call</span>}
            </span>}
        </div>;
    }

    return <div className="min-w-0 space-y-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">Agent loop</h3>
            <Button type="button" variant="outline" size="sm" onClick={openTools}><Wrench aria-hidden />{toolCount > 0 ? toolLabel : 'Choose tools'}</Button>
        </div>
        <fieldset className="space-y-2">
            <legend className="sr-only">How to respond</legend>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
                {([['direct', 'Direct'], ['tools', 'Tool loop'], ['smart', 'Smart']] as const).map(([value, title]) =>
                    <label key={value} className={cn('flex min-h-10 cursor-pointer items-center justify-center rounded-md px-1 text-center focus-within:ring-2 focus-within:ring-ring',
                        preset === value && 'bg-background font-medium shadow-sm')}>
                        <input className="sr-only" type="radio" name="responseMode" checked={preset === value}
                            onChange={() => updateLoop({mode:value})} />{title}
                    </label>)}
            </div>
            <p className="text-xs text-muted-foreground">{preset === 'direct' ? 'Reply without tools. Your tool selection stays saved.'
                : onePass ? 'One model pass leaves no room for tools. Increase Model passes per turn to use them.'
                : preset === 'tools' ? 'Offer all permitted tools. The model decides which to use.'
                : visitor ? 'Choose public reads based on the current question. Writes, private tools and automatic transfers are blocked.'
                : 'Find relevant tools before answering. The browser uses MiniLM. Hosted models use keyword matching when you select Smart.'}</p>
        </fieldset>
        {showTools && !toolCount && <p role="status" className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
            <span className="font-medium">No tools selected. </span>
            You can configure the loop now. Choose {visitor ? 'a public read-only tool' : 'a tool'} in Capabilities to enable tool calls.
        </p>}
        {onePass && preset!=='direct' && <Button type="button" variant="outline" size="sm"
            onClick={()=>passInput.current?.focus()}>Edit model pass limit</Button>}
        {!visitor && preset==='smart' && !onePass && <details className="rounded-lg border px-3 py-2">
            <summary className="cursor-pointer font-medium">Smart answers</summary>
            <div className="mt-3 space-y-2">
                <label className="grid min-w-0 gap-1">Simple calculations
                    <select className="h-9 min-w-0 rounded border bg-background px-2"
                        aria-describedby={calculationHelp} value={loop?.calculation ?? 'auto'}
                        onChange={e=>updateLoop({calculation:e.target.value as LoopSettings['calculation']})}>
                        <option value="auto">Automatic</option>
                        <option value="exact">Use the built-in calculator</option>
                        <option value="model">Ask the model</option>
                    </select>
                </label>
                <p id={calculationHelp} className="text-xs text-muted-foreground">With the standard prompt, Smart can answer simple integer questions without a model call. Automatic uses the model with custom response settings. Custom instructions and skills always use the model.</p>
                <p className="text-xs text-muted-foreground">Ambiguous workspace requests can pause for clarification. Changes still require approval. See the route taken in Test → Stats.</p>
            </div>
        </details>}
        <div role="group" aria-label="Edit agent loop" className="flex gap-1">
            {['Steps','Visual loop'].map((name,i)=><Button key={name} type="button" size="sm"
                variant={branches===!!i?'secondary':'ghost'} aria-pressed={branches===!!i}
                onClick={()=>setBranches(!!i)}>{name}</Button>)}
        </div>
        {branches ? <Suspense fallback="Opening flow…">
            <BranchEditor visitor={visitor} loop={loop} update={updateLoop} replay={replay} openTools={openTools} openSettings={openSettings} toolCount={toolCount}/>
        </Suspense> : <>
        {showTools && <label className="grid gap-1">Skip tools when
            <select className="h-9 rounded-md border bg-background px-2" value={loop?.directWhen??'never'}
                onChange={e=>updateLoop({directWhen:e.target.value as LoopSettings['directWhen']})}>
                <option value="never">No exception</option><option value="first">First message in context</option>
                <option value="followup">A follow-up in context</option><option value="image">An image is attached</option>
            </select>
        </label>}
        <div role="group" aria-label="Agent loop steps"
            className="grid auto-rows-fr grid-cols-[9%_minmax(0,1fr)_1.25rem_33%] rounded-lg border bg-muted/40 px-2">
            {node('context', 1, 'Build context')}
            {node('model', 2, showTools ? modes[mode] : 'Direct reply')}
            {node('reply', 2, 'End turn', true)}
            {showTools && <>
                {node('access', 3, 'Check grants')}
                {node('denied', 3, 'If denied', true)}
                {node('tool', 4, canCallTools ? 'If allowed' : 'Awaiting tool selection')}
                {node('result', 5, 'Check limits')}
                {node('stop', 5, callLabel, true)}
                <div className="relative col-start-1 row-start-2 row-end-6 text-primary">
                    <div className="absolute inset-y-[12.5%] left-1/2 right-0 rounded-l-lg border-y-2 border-l-2 border-current">
                        <ArrowRight aria-hidden className="absolute -top-px right-0 size-4 -translate-y-1/2" />
                        <span className="absolute left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 rotate-180 whitespace-nowrap rounded bg-background py-2 text-xs font-medium [writing-mode:vertical-rl]">
                            Return result to model
                        </span>
                    </div>
                </div>
            </>}
        </div>
        <div id={description} className="space-y-1" aria-live="polite">
            <p className="font-medium">{steps[focus].name}</p>
            <p className="text-muted-foreground">{focus === 'model' && !showTools ? 'The model answers or asks a follow-up question.' : steps[focus].help}</p>
            {visitor && focus === 'reply' && <p>Replies stay in this chat. Visitors cannot delegate to workspace agents.</p>}
            {!visitor && focus === 'reply' && <label className="flex items-start gap-2 py-2">
                <input type="checkbox" className="mt-1" checked={loop?.handoff === 'ask'}
                    onChange={e=>updateLoop({handoff:e.target.checked?'ask':'off'})} />
                <span>Offer a hosted second opinion after a reply
                    <span className="block text-xs text-muted-foreground">Ask before sending one message. No tools or attachments.</span>
                </span>
            </label>}
            {focus === 'reply' && loop?.handoff === 'ask' && <Suspense fallback={<p>Loading destinations…</p>}>
                <FallbackModels value={loop.fallbackModels ?? []} onChange={fallbackModels=>updateLoop({ fallbackModels })}/>
            </Suspense>}
            {!visitor && focus === 'reply' && <details className="py-2">
                <summary className="cursor-pointer">After a failed reply · {loop?.recoveryModels?.length||'Off'}</summary>
                <Suspense fallback={<p>Loading fallback models…</p>}>
                    <FallbackModels recovery value={loop?.recoveryModels ?? []} onChange={recoveryModels=>updateLoop({recoveryModels})}/>
                </Suspense>
            </details>}
            {focus === 'model' && <label className="grid gap-1 py-2">Browser Qwen reasoning
                <select className="h-9 rounded border bg-background px-2" value={loop?.thinking ?? 'default'}
                    onChange={e=>updateLoop({thinking:e.target.value as LoopSettings['thinking']})}>
                    <option value="default">Use browser settings</option>
                    <option value="off">Off</option>
                    <option value="adaptive">Adaptive for complex requests</option>
                </select>
                {loop?.thinking==='adaptive' && <span className="text-xs text-muted-foreground">Adaptive reasoning uses MiniLM for complex browser Qwen requests.</span>}
            </label>}
            {focus === 'context' && <div className="flex flex-wrap gap-3 py-2">
                <label className="grid gap-1">Skill instructions
                    <select className="h-9 rounded border bg-background px-2" value={loop?.skillMode ?? 'always'}
                        onChange={e=>updateLoop({skillMode:e.target.value as LoopSettings['skillMode']})}>
                        <option value="always">All selected skills</option><option value="relevant">Relevant skills</option><option value="off">Off</option>
                    </select>
                </label>
                {loop?.skillMode === 'relevant' && <p className="text-xs text-muted-foreground">MiniLM matches up to three skills on this device. Hosted agents and browsers without MiniLM use keywords.</p>}
                <p className="text-xs text-muted-foreground">Move skills in Prompt under Instruction order.</p>
            </div>}
            {focus === 'access' && <label className="flex items-center gap-2 py-2">
                <input type="checkbox" disabled={visitor} checked={loop?.writePolicy === 'deny'}
                    onChange={e=>updateLoop({writePolicy:e.target.checked?'deny':'review'})} />Use read-only tools only
            </label>}
            {focus === 'tool' && <label className="flex flex-wrap items-center gap-2 py-2">Extra attempts for unavailable reads
                <select className="h-9 rounded border bg-background px-2" value={loop?.readRetries ?? 0}
                    onChange={e=>updateLoop({readRetries:Number(e.target.value)})}>
                    <option value={0}>None</option><option value={1}>Once</option><option value={2}>Twice</option>
                </select>
            </label>}
            {focus === 'tool' && <label className="grid gap-1 py-2">If a read is still unavailable
                <select className="h-9 rounded border bg-background px-2" value={loop?.readFailure ?? 'error'}
                    onChange={e=>updateLoop({readFailure:e.target.value==='explain'?'explain':'error'})}>
                    <option value="error">Report the error</option>
                    <option value="explain">Let the agent explain what it couldn’t read</option>
                </select>
                <span className="text-xs text-muted-foreground">Applies to temporary service errors only. Changes are never retried.</span>
            </label>}
            {focus === 'tool' && <label className="flex items-start gap-2 py-2">
                <input type="checkbox" className="mt-1" checked={loop?.parallelReads === true}
                    onChange={event=>updateLoop({parallelReads:event.target.checked})} />
                <span>Run independent reads together
                    <span className="block text-xs text-muted-foreground">Up to four in the same native request. Writes and text calls run one at a time.</span>
                </span>
            </label>}
            {(focus === 'result' || focus === 'stop') && <div className="flex flex-wrap gap-3">
                <Button type="button" variant="link" className="h-auto p-0"
                    onClick={()=>passInput.current?.focus()}>Edit model pass limit</Button>
                <Button type="button" variant="link" className="h-auto p-0"
                    onClick={()=>deadlineInput.current?.focus()}>Edit turn deadline</Button>
            </div>}
            {focus === 'tool' || focus === 'access' || focus === 'denied'
                ? <Button type="button" variant="link" className="h-auto p-0" onClick={openTools}>Edit available tools</Button>
                : ['context', 'model', 'reply'].includes(focus) &&
                    <Button type="button" variant="link" className="h-auto p-0" onClick={openSettings}>Model settings</Button>}
        </div>
        </>}
        <fieldset className="min-w-0 space-y-3 rounded-lg border p-3" aria-describedby={limitsHelp}>
            <legend className="px-1 font-medium">Turn limits and tool calling</legend>
            <fieldset disabled={onePass} className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 disabled:opacity-50">
                <legend className="mb-1">Preferred tool mode</legend>
                {(['auto', 'native', 'text'] as const).map(key => <label key={key} className="flex min-h-8 items-center gap-2">
                    <input type="radio" name="toolCalling" value={key} checked={mode === key}
                        onChange={() => updateLoop({ toolCalling: key })} />
                    {modes[key]}
                </label>)}
            </fieldset>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-3">
                <label className="grid min-w-0 gap-1">Model passes per turn
                    <Input ref={passInput} type="number" name="maxModelPasses" disabled={preset === 'direct'} min={1} max={KERNEL_MAX_TOOL_STEPS}
                        value={preset === 'direct' ? 1 : loop?.maxModelPasses ?? ''} placeholder={String(calls + 1)}
                        onChange={event => updateLoop({maxModelPasses: event.target.value ? event.target.valueAsNumber : null})} />
                </label>
                <label className="grid min-w-0 gap-1">Tool calls per turn
                    <Input type="number" name="maxToolSteps" disabled={onePass} min={1} max={WORKSPACE_MAX_TOOL_CALLS} step={1}
                        value={loop?.maxToolSteps ?? ''} placeholder={String(WORKSPACE_DEFAULT_TOOL_CALLS)}
                        onChange={event => updateLoop({ maxToolSteps: event.target.value ? event.target.valueAsNumber : null })} />
                </label>
                <label className="grid min-w-0 gap-1">Turn deadline (ms)
                    <Input ref={deadlineInput} type="number" name="turnBudgetMs" min={1} max={visitor?90000:WORKSPACE_MAX_TURN_MS} step={1}
                        value={loop?.turnBudgetMs ?? ''} placeholder="Runtime default"
                        onChange={event => updateLoop({ turnBudgetMs: event.target.value ? event.target.valueAsNumber : null })} />
                </label>
            </div>
            {!error && <p className="text-xs font-medium">Up to {limits.passes} model {limits.passes===1?'pass':'passes'} · {canCallTools ? (mode==='text'?limits.passes-1:limits.calls) : 0} tool calls
                {loop?.turnBudgetMs ? ' · '+loop.turnBudgetMs.toLocaleString()+' ms' : ' · Runtime deadline'}
            </p>}
            {error && <p role="alert" className="text-destructive">{error}</p>}
            <p id={limitsHelp} className="text-xs text-muted-foreground">
                {visitor && 'Visitor turns are limited to 90 seconds. '}The last pass is for the answer. Leave passes blank for one per tool call plus the answer. Hosted runtimes may shorten the deadline.
                Text mode works with text-only browser turns. Hosted models and image turns use native calls when available.
            </p>
        </fieldset>
    </div>;
}
