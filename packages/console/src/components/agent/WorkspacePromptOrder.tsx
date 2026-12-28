import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, RotateCcw } from 'lucide-react';
import { workspacePromptOrder, workspaceContextSuffix, workspaceGrants, workspaceInstructions,
    type LoopSettings, type WorkspacePromptBlock } from '@frontbase/agent/control-plane';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { WorkspaceAgentDraft, WorkspaceAgentProfile } from './workspaceAgentProfile';

export const instructionLabels: Record<WorkspacePromptBlock, string> = {
    instructions: 'Prompt blocks', context: 'Workspace role', screen: 'Current screen', response: 'Response format', tools: 'Tool instructions',
    views: 'Visual replies', skills: 'Skills',
};

export function WorkspacePromptOrder({profile, registry, updateLoop, visitor}: {
    visitor?: boolean;
    profile: WorkspaceAgentDraft;
    registry: Pick<WorkspaceAgentProfile, 'tools'|'skills'>;
    updateLoop: (loop: LoopSettings) => void;
}) {
    const labels = visitor ? { ...instructionLabels, context:'Workspace role (private)', screen:'Workspace screen (private)' } : instructionLabels;
    const { loop } = profile;
    const [sample, setSample] = useState('');
    const [announcement, announce] = useState('');
    const dragged = useRef<number | null>(null);
    const order = workspacePromptOrder(loop);
    const selected = registry.skills.filter(skill => profile.skills.includes(skill.id));
    const hasTools = workspaceGrants(loop, profile.tools, registry.tools).length > 0;
    const context = workspaceContextSuffix(profile.context, 'owner', 'settings');
    const preview = workspaceInstructions(profile.systemPrompt, loop, sample, selected, { context, hasTools, ...(visitor && {audience:'visitor' as const}) });
    const refs = profile.context;
    const retrieval = !visitor && (refs?.notes || refs?.pages || refs?.savedViews || refs?.components);
    const enabled = {
        instructions: true, tools: hasTools && !!loop?.toolGuidance?.trim(), context: !!refs?.role,
        screen: !!refs?.screen, response: !!loop?.responseGuidance?.trim(),
        views: loop?.views, skills: selected.length > 0 && loop?.skillMode !== 'off',
    };
    function move(from: number, to: number) {
        if (from === to || to < 0 || to >= order.length) return;
        const next = [...order];
        const [item] = next.splice(from, 1);
        next.splice(to, 0, item);
        updateLoop({...loop, promptOrder: next});
        announce(labels[item] + ' moved to position ' + (to + 1));
    }
    function reset() {
        const next = {...loop};
        delete next.promptOrder;
        delete next.skillPosition;
        updateLoop(next);
        announce('Default order restored');
    }
    return <details className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer font-medium">Instruction order</summary>
        <p className="my-2 text-xs text-muted-foreground">Drag or use the arrows. Empty blocks are skipped. History, user messages and tool definitions keep their model-specific format.</p>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-4">
            <div className="min-w-0 space-y-2">
                <ol className="divide-y rounded-md border" aria-label="Instruction order">
                    {order.map((key, i) => <li key={key} draggable
                        onDragStart={event => {
                            event.dataTransfer.setData('text/plain', labels[key]);
                            dragged.current = i;
                        }}
                        onDragEnd={() => {dragged.current = null;}}
                        onDragOver={event => {if (dragged.current !== null) event.preventDefault();}}
                        onDrop={event => {
                            event.preventDefault();
                            if (dragged.current !== null) move(dragged.current, i);
                            dragged.current = null;
                        }}
                        className="flex items-center gap-1 px-1 py-1">
                        <GripVertical aria-hidden className="size-4 shrink-0 cursor-grab text-muted-foreground" />
                        <span className="flex-1">{labels[key]}{!enabled[key] && <small className="ml-1 text-muted-foreground">Skipped</small>}</span>
                        <Button type="button" variant="ghost" size="icon" onClick={() => move(i,i-1)}
                            disabled={!i} aria-label={'Move ' + labels[key] + ' up'}><ArrowUp /></Button>
                        <Button type="button" variant="ghost" size="icon" onClick={() => move(i,i+1)}
                            disabled={i === order.length-1} aria-label={'Move ' + labels[key] + ' down'}><ArrowDown /></Button>
                    </li>)}
                </ol>
                <span className="sr-only" role="status">{announcement}</span>
                <Button type="button" size="sm" variant="ghost" onClick={reset}
                    disabled={!loop?.promptOrder && !loop?.skillPosition}><RotateCcw />Restore default order</Button>
                <label className="grid gap-1">Include skills
                    <select className="rounded border bg-background p-2" value={loop?.skillMode ?? 'always'}
                        onChange={e=>updateLoop({...loop,skillMode:e.target.value as LoopSettings['skillMode']})}>
                        <option value="always">Always</option><option value="relevant">When relevant</option><option value="off">Off</option>
                    </select>
                </label>
                <label className="grid gap-1">Tool instructions
                    <textarea className="rounded-md border bg-background p-2" rows={3} maxLength={1200}
                        placeholder="Optional guidance when tools are available" value={loop?.toolGuidance ?? ''}
                        onChange={e=>updateLoop({...loop, toolGuidance:e.target.value})}/>
                </label>
                <label className="grid gap-1">Response format
                    <textarea className="rounded-md border bg-background p-2" rows={2} maxLength={600}
                        placeholder="For example, give a short answer followed by a list."
                        value={loop?.responseGuidance ?? ''}
                        onChange={event=>updateLoop({...loop, responseGuidance:event.target.value})}/>
                </label>
                <p className="text-xs text-muted-foreground">Applies to model replies, including Direct. Instructions cannot grant access or bypass review.</p>
            </div>
            <div className="min-w-0 space-y-2">
                <h3 className="font-medium">Sample system prompt</h3>
                <p className="text-xs text-muted-foreground">Uses the selected tools and sample live context where enabled. Actual matches depend on the message and runtime.</p>
                {loop?.skillMode === 'relevant' && <label className="grid gap-1">Sample message for keyword matching
                    <Input value={sample} onChange={event=>setSample(event.target.value)} />
                </label>}
                <pre aria-label="Sample system prompt" className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted/40 p-3 font-sans text-sm">{preview}</pre>
                <details className="text-xs">
                    <summary className="cursor-pointer">What follows the instructions?</summary>
                    <ol className="list-decimal space-y-1 py-2 pl-5">
                        <li>{refs?.historyTurns === 0 ? 'No chat history' : refs?.historyTurns ? 'Up to '+refs.historyTurns+' previous turns' : 'Chat history within the runtime limit'}</li>
                        <li>{sample || 'Your message'}{retrieval && <span className="block text-muted-foreground">In this browser, up to {refs?.referenceLimit ?? 8} local matches appear {refs?.referencePosition ?? 'after'} the question as data.</span>}</li>
                        <li>Assistant reply{hasTools && !retrieval ? ' with '+(loop?.toolCalling ?? 'auto')+' tool calling' : ''}</li>
                    </ol>
                    <p>The model controls role markers and the assistant prefix. Custom templates are unavailable for these runtimes.</p>
                </details>
            </div>
        </div>
    </details>;
}
