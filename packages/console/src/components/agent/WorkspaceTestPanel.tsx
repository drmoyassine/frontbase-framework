import {ScreenTestControls} from './ScreenCheckControl';
import { FIELD_INSTRUCTIONS, EXTRACTION_INSTRUCTIONS } from '@frontbase/agent/control-plane';
import { useEffect, useRef, useState } from 'react';
import {contextSections} from '@frontbase/agent/control-plane';
import { SquarePen, X } from 'lucide-react';
import { useAuthStore } from '@/stores/auth';
import { useActiveProject } from '@/stores/useActiveProject';
import { Button } from '@/components/ui/button';
import { instructionLabels } from './WorkspacePromptOrder';
import { WorkspaceTurnReport } from './WorkspaceTurnReport';
import { WorkspaceAgentChat } from './WorkspaceAgentChat';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
import { flowKey, flowReplay, type FlowReplay, observeTestTurn, type LoopStep, type TestTrace, type StartTest } from './workspaceTestTrace';

interface TestProps {
    draft: WorkspaceAgentProfile;
    published: WorkspaceAgentProfile;
    onClose: () => void;
    onReplay?: (replay?:FlowReplay)=>void;
    onStep: (step?: LoopStep) => void;
}

const views = ['Chat', 'Steps', 'Input', 'Stats'] as const;
type View = typeof views[number];

function duration(ms?: number) {
    if (ms === undefined) return '—';
    return ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(2) + ' s';
}

const names={core:'Core memory',working:'Working summary',retrieved:'Retrieved notes',recent:'Recent exchanges',
    application:'Application context',tools:'Tools'};
function ContextReport({trace}:{trace:TestTrace}){
    const data=trace.allocation;
    if(!data)return null;
    return <div className="space-y-2 rounded-lg border p-3">
        <dt className="font-medium">Last input · {data.used.toLocaleString()} / {data.window.toLocaleString()}</dt>
        <dd className="space-y-1.5 text-xs">
            <p>Estimated with chat formatting · input ceiling {data.ceiling.toLocaleString()}</p>
            {data.before>data.used && <p>Shortened by {data.before-data.used} tokens to fit the budget.</p>}
            <p>Required input · {data.protectedTokens} tokens</p>
            <p>{data.ceiling-data.used} tokens available before the input ceiling. {data.window-data.ceiling} reserved outside the input budget.</p>
            {data.sections.some((n,i)=>i%2&&n>0)&&<p>Required items stay first. Section limits and the remaining budget exclude lower-priority items from this pass. Saved data stays intact.</p>}
            {contextSections.map((section,i)=>{
                const count=data.sections[2*i],omitted=data.sections[2*i+1];
                return <div key={section}>
                    <div className="flex flex-wrap justify-between gap-1"><span>{names[section]}</span>
                        <span>{count} tokens{omitted>0?' · '+omitted+(omitted===1?' item':' items')+' omitted for budget':''}</span></div>
                    <progress className="h-1 w-full" aria-label={names[section]} value={count} max={data.ceiling}/>
                </div>;
            })}
            {!!trace.entries?.length&&<details>
                <summary className="cursor-pointer">Context entries · first {trace.entries.length}</summary>
                {trace.entries.map((entry,i)=><p key={i}>
                    {names[contextSections[entry.section]]} · {i+1} · {entry.tokens?entry.tokens+' tokens':'omitted for budget'}{entry.required?' · required':''}
                </p>)}
            </details>}
            {trace.prefix&&<p>Reused {trace.prefix.reused} tokens · evaluated {trace.prefix.added}</p>}
        </dd>
    </div>;
}

function TestSession({ draft, published, onClose, onStep, onReplay, deviceScope }: TestProps & { deviceScope?: string }) {
    const [source, setSource] = useState<'Draft' | 'Published'>('Draft');
    const [session, setSession] = useState(0);
    const [view, setView] = useState<View>('Chat');
    const [trace, setTrace] = useState<TestTrace>();
    const [cursor, setCursor] = useState(0);
    const selected = source === 'Draft' ? draft : published;
    const current = useRef(0);
    const replayRef=useRef(onReplay);
    replayRef.current=onReplay;
    const stepRef = useRef(onStep);
    stepRef.current = onStep;
    useEffect(() => () => {
        current.current++;
        stepRef.current();
        replayRef.current?.();
    }, []);

    function newSession(next = source) {
        current.current++;
        setSource(next);
        setTrace(undefined);
        setSession(id => id + 1);
        setView('Chat');
        onStep();
        onReplay?.();
    }
    const startTest: StartTest = (message, model, path) => {
        const request = ++current.current;
        const policy=flowKey(selected.profile?.loop);
        return observeTestTurn(message, model, path, selected, next => {
            if (request !== current.current) return;
            setTrace(next);
            replayRef.current?.(flowReplay(next,policy));
            setCursor(next.steps.length - 1);
            stepRef.current(next.steps.at(-1)?.step);
        });
    };
    return <aside aria-label="Agent test" className="flex h-[36rem] min-w-0 flex-col gap-3 rounded-xl border bg-muted/25 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold">Test
                <span className="rounded bg-background px-1.5 py-0.5 text-xs font-normal text-muted-foreground">Live runtime</span>
            </h3>
            <div className="flex items-center gap-1">
                <Button type="button" size="icon" variant="ghost" className="size-8" aria-label="New test chat" title="New test chat"
                    onClick={() => newSession()}><SquarePen /></Button>
                <Button type="button" size="icon" variant="ghost" className="size-8" aria-label="Close test" onClick={onClose}><X /></Button>
            </div>
        </div>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Test version">
            {(['Draft', 'Published'] as const).map(mode => <Button key={mode} type="button" size="sm"
                className="h-8 text-xs" variant={source === mode ? 'default' : 'outline'}
                aria-pressed={source === mode} onClick={() => { if (source !== mode) newSession(mode); }}>{mode}</Button>)}
        </div>
        <p className="text-xs text-muted-foreground">
            {source === 'Draft' ? 'Tests use your draft with published tool permissions. Review any proposed changes.'
                : 'Uses the published workspace agent. Tool calls can affect real data.'}
        </p>
        <div role="group" aria-label="Test details" className="grid grid-cols-4 gap-1 rounded-lg border bg-muted p-1">
            {views.map(name => <button key={name} type="button" aria-pressed={view === name}
                className="rounded-md px-1 py-1.5 text-xs text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
                onClick={() => setView(name)}>{name}</button>)}
        </div>
        <ScreenTestControls/>
        {/* Keep the conversation and the browser model alive while inspecting the latest turn. */}
        <div className={view === 'Chat' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
            <WorkspaceAgentChat key={session} isOpen onClose={onClose} deviceScope={deviceScope}
                preview={source === 'Draft' ? draft : undefined} startTest={startTest} />
        </div>
        {view !== 'Chat' && <div className="min-h-0 flex-1 space-y-3 overflow-y-auto text-sm [overflow-wrap:anywhere]">
            {trace && <div className="text-xs text-muted-foreground">Latest turn · {trace.model} · {trace.path}</div>}
            {trace?.decision && view!=='Input' && <WorkspaceTurnReport trace={trace} details={view==='Stats'} />}
            {view === 'Input' ? <>
                {trace?.decision?.blocks && <div className="space-y-1 text-xs">
                    <h4 className="font-medium">Instruction order used</h4>
                    <p>{trace.decision.blocks.map(key => instructionLabels[key]).join(' → ') || 'Runtime conversation default'}</p>
                    <p className="text-muted-foreground">Before context limits and model formatting. Live values and private sources stay hidden.</p>
                </div>}
                {trace?.decision?.protocol === 'none' && <p className="text-xs">This turn skipped model generation.</p>}
                {trace?.decision?.source==='field-v1' && <div className="space-y-1 text-xs">
                    <h4 className="font-medium">Added after profile · field format v1</h4>
                    <p>{FIELD_INSTRUCTIONS}</p>
                </div>}
                {trace?.decision?.source==='field-v2' && <div className="space-y-1 text-xs">
                    <h4 className="font-medium">Added after profile · field format v2</h4>
                    <p>{EXTRACTION_INSTRUCTIONS}</p>
                    <p>Only the selected record goes to the model. FrontAgent checks the returned value against that record and applies your missing-value format.</p>
                </div>}
                <h4 className="font-medium">Profile instructions</h4>
                <pre className="whitespace-pre-wrap rounded-md border bg-background p-2 text-xs">
                    {trace?.prompt ?? selected.profile?.systemPrompt ?? selected.defaultPrompt}
                </pre>
                {trace?.nativeTools && <p className="text-xs">Native tools on last pass · {trace.nativeTools.join(', ') || 'None'}</p>}
                {trace && <><h4 className="font-medium">Message</h4><p className="whitespace-pre-wrap">{trace.message}</p></>}
            </> : !trace ? <p className="text-muted-foreground">Send a message to inspect the latest turn.</p> :
            view === 'Steps' ? <ol className="space-y-1.5">{trace.steps.map(({ title, step, ms }, i) =>
                <li key={i}>
                    <button type="button" aria-pressed={i === cursor}
                        className="flex w-full items-center gap-2 rounded-lg border bg-background p-2 text-left text-xs aria-pressed:border-primary"
                        onClick={() => { setCursor(i); onStep(step); }}>
                        <span className="text-muted-foreground">{i + 1}</span>
                        <span className="min-w-0 flex-1">{title}</span>
                        <span className="tabular-nums text-muted-foreground">{duration(ms)}</span>
                    </button>
                </li>)}</ol> :
            <dl className="space-y-3 text-sm">
                <ContextReport trace={trace}/>
                {!trace.allocation&&trace.decision?.passes!==0&&<div><dt>Context breakdown</dt><dd className="text-xs text-muted-foreground">No section counts reported for this turn. No tokens are estimated here.</dd></div>}
                <div className="flex flex-wrap justify-between gap-1"><dt>First reply text</dt><dd>{duration(trace.firstTextMs)}</dd></div>
                {!trace.decision && <div className="flex flex-wrap justify-between gap-1"><dt>Total time</dt><dd>{duration(trace.totalMs)}</dd></div>}
                {trace.passes?.map((pass,i) => <div key={i} className="flex flex-wrap justify-between gap-1 border-t pt-2">
                    <dt>Pass {i+1}</dt><dd className="tabular-nums">{pass.tokens ?? 'Usage unavailable'}
                        {pass.elapsed != null && ' · ' + duration(pass.elapsed)}</dd>
                </div>)}
                {trace.passes?.length ? <div className="text-xs text-muted-foreground"><dt className="sr-only">Pass timing</dt>
                    <dd>{trace.path === 'Browser' ? 'Context includes the prompt, reused tokens and reply.' :
                        'Input and output are token counts when reported. Hosted times can include tool execution.'}</dd></div> : null}
                {trace.usage && !trace.passes?.length && <div><dt>Last model pass</dt><dd>{trace.usage} tokens</dd></div>}
            </dl>}
        </div>}
        <p className="text-xs text-muted-foreground">{view === 'Chat' ? 'Enter to send · Shift + Enter for a new line'
            : view === 'Steps' ? 'Reported events and elapsed time since submit.' : 'Only this session is shown.'}</p>
    </aside>;
}

export function WorkspaceTestPanel(props: TestProps) {
    // Match the signed-in workspace chat scope. Each mounted chat still has
    // its own conversation ID, so only the model weights can be shared.
    const user = useAuthStore(s => s.user);
    const tenant = useAuthStore(s => s.tenant);
    const impersonated = useAuthStore(s => s.isImpersonating ? s.user?.id : undefined);
    const project = useActiveProject(s => s.activeProjectId);
    const scope = user?.id ? JSON.stringify([tenant?.id ?? user.tenant_id ?? user.tenant_slug ?? '_root', user.id, impersonated, project]) : undefined;
    return <TestSession key={scope} deviceScope={scope} {...props} />;
}
