import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import ReactFlow, { Background, Controls, Handle, MarkerType, Position, type NodeProps } from 'reactflow';
import 'reactflow/dist/style.css';
import { editWorkspaceStage, graphPolicyError, KERNEL_MAX_TOOL_STEPS, WORKSPACE_DEFAULT_TOOL_CALLS, WORKSPACE_MAX_TOOL_CALLS, WORKSPACE_MAX_TURN_MS, workspaceGraph, workspaceLimits, type LoopSettings, type Stage } from '@frontbase/agent/control-plane';
import { flowKey, type FlowReplay } from './workspaceTestTrace';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const FallbackModels = lazy(() => import('./WorkspaceFallbackModels'));

const names:Record<Stage,string>={
    trigger:'Message', choice:'Choose route', retrieval:'Find tools', context:'Check context',
    inference:'Model', action:'Check & run', reply:'Reply',
};
const layout:Record<Stage,[number,number]>={
    trigger:[20,12],choice:[235,12],retrieval:[460,12],context:[460,148],
    inference:[235,148],action:[235,290],reply:[20,148],
};
const rules={never:'No exception',first:'First message',followup:'Follow-up',image:'Image attached'};
const exceptions=['first','followup','image'] as const;
type Props={
    visitor?:boolean;
    loop?:LoopSettings;update:(patch:LoopSettings)=>void;replay?:FlowReplay;
    openTools:()=>void;openSettings:()=>void;toolCount:number;
};

function Step({id,data}:NodeProps<{summary:string;active:boolean;focused:boolean;timing?:string;tools:boolean}>){
    const input=id==='choice'||id==='retrieval'?Position.Left:
        id==='reply'||id==='inference'?Position.Right:Position.Top;
    const output=id==='context'||id==='inference'?Position.Left:
        id==='retrieval'?Position.Bottom:Position.Right;
    return <div className={'w-44 rounded-lg border bg-background px-3 py-2 shadow-sm '+
        (data.active?'border-primary ring-2 ring-primary/40':data.focused?'border-primary':'border-border')}>
        {id!=='trigger' && <Handle type="target" position={input} isConnectableStart={false} isConnectable={id==='context'}/>}
        {id==='reply' && data.tools && <Handle type="target" id="verified" position={Position.Top} isConnectable={false}/>}
        {id==='context' && data.tools && <Handle type="target" id="returned" position={Position.Bottom} isConnectable={false}/>}
        <div className="text-left font-semibold">{names[id as Stage]}</div>
        <div className="text-left text-xs text-muted-foreground">{data.summary}</div>
        {data.timing && <div className="text-left text-xs tabular-nums text-primary">{data.timing}</div>}
        {id!=='reply' && <Handle type="source" position={output} isConnectable={false}/>}
        {id==='inference' && data.tools && <Handle type="source" id="requested" position={Position.Bottom} isConnectable={false}/>}
        {id==='choice' && data.tools && <div className="mt-1.5 flex justify-between text-[10px]">
            {exceptions.map((key,i)=><span className="relative" key={key}>
                {['First','Next','Image'][i]}
                <Handle position={Position.Bottom} type="source" id={key} isConnectableEnd={false}
                    title={'Skip tools · '+rules[key]} style={{width:10,height:10,bottom:-9,background:'hsl(var(--primary))'}}/>
            </span>)}
        </div>}
    </div>;
}
const nodeTypes={stage:Step};
const selectClass='min-h-9 rounded-md border bg-background px-2 text-sm';

export default function BranchEditor({visitor,loop={},update,replay,openTools,openSettings,toolCount}:Props){
    const [selected,select]=useState<Stage>('choice');
    const [positions,move]=useState<Partial<Record<Stage,{x:number;y:number}>>>({});
    const [error,fail]=useState('');
    const [replaying,seek]=useState<{replay:FlowReplay;index:number}>();
    const [recoveryOpen,setRecoveryOpen]=useState(false);
    // Enter/Space on a focused node selects it and moves focus to the first control of its stage; a pointer click does not.
    const panel=useRef<HTMLDivElement>(null),keyboard=useRef(false);
    const [focusPanel,setFocusPanel]=useState(false);
    useEffect(()=>{ if(focusPanel){setFocusPanel(false);panel.current?.querySelector<HTMLElement>('input,select,button')?.focus();} },[focusPanel]);
    const graph=workspaceGraph(loop);
    const limits=workspaceLimits(loop);
    const preset=loop.mode??'smart';
    const tools=limits.calls>0;
    // Shown before any stage edit: an invalid unrelated field makes every stage edit fail with this message.
    const draftError=graphPolicyError(loop);
    const active=tools || (selected!=='action' && selected!=='retrieval') ? selected : 'choice';
    const compatible=replay?.policy===flowKey(loop);
    const events=compatible && replay?replay.events:[];
    const index=replaying && replaying.replay===replay?replaying.index:events.length-1;
    const event=events[index];
    function change(id:Stage,patch:LoopSettings){
        try{
            const compiled=editWorkspaceStage(loop,id,patch);
            update(compiled);
            fail('');
        }catch(e){fail(e instanceof Error?e.message:'Invalid loop.');}
    }
    const summary:Record<Stage,string>={
        trigger:loop.turnBudgetMs?loop.turnBudgetMs+' ms deadline':'Runtime deadline',
        choice:tools?rules[loop.directWhen??'never']:'Direct · no tools',
        retrieval:!toolCount?'No tools selected':loop.mode==='tools'?'All allowed tools':'Relevant tools',
        context:loop.reusePrefix===false?'Fresh prompt':'Reuse prefix',
        inference:limits.passes+' pass'+(limits.passes===1?'':'es')+' · '+(loop.toolCalling??'auto'),
        action:!toolCount?'Awaiting tool selection':limits.calls+' calls · '+(loop.writePolicy==='deny'?'Read only':'Review writes'),
        reply:(loop.views?'Text & views':'Text')+(loop.handoff==='ask'?' · handoff':''),
    };
    const nodes=graph.nodes.filter(n=>graph.edges.some(e=>e.source===n.id||e.target===n.id)).map(({id})=>{
        const [x,y]=layout[id];
        const seen=events.slice(0,index+1).reverse().find(step=>step.stage===id);
        const timing=seen && ((seen.elapsed==null?'at '+seen.at:seen.elapsed)+' ms'+(seen.usage?' · '+seen.usage:''));
        return {id,type:'stage',position:positions[id]??{x,y},ariaLabel:names[id],
            data:{summary:summary[id],timing,active:event?.stage===id,focused:active===id,tools}};
    });
    const edges=graph.edges.map(({source,target,when})=>{
        const exception=source==='choice' && when!=='default';
        const live=event?.stage===target && events[index-1]?.stage===source;
        return {id:source+'-'+target,source,target,sourceHandle:exception||when==='requested'?when:undefined,
            targetHandle:when==='result'?'returned':when==='verified'?'verified':undefined,
            type:'smoothstep',animated:live,label:exception?'Direct':when==='result'?'Tool result':when==='verified'?'Verified':undefined,
            style:{stroke:live?'hsl(var(--primary))':'hsl(var(--muted-foreground))',strokeDasharray:exception?'5 4':undefined},
            labelBgStyle:{fill:'hsl(var(--background))'},labelStyle:{fill:'hsl(var(--foreground))',fontSize:11},
            markerEnd:{type:MarkerType.ArrowClosed}};
    });
    return <div className="space-y-3 rounded-lg border p-3" onKeyDownCapture={()=>{keyboard.current=true;}} onPointerDownCapture={()=>{keyboard.current=false;}}>
        <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-w-0 flex-1 flex-wrap items-center gap-2">Edit step
                <select className={selectClass} value={active} onChange={e=>select(e.target.value as Stage)}>
                    {nodes.map(n=><option key={n.id} value={n.id}>{names[n.id]}</option>)}
                </select>
            </label>
            <Button type="button" size="sm" variant="ghost" onClick={()=>move({})}>Reset layout</Button>
        </div>
        <div className="h-80 min-w-0 overflow-hidden rounded-md bg-muted/40">
            <ReactFlow key={tools?'loop':'direct'} fitView fitViewOptions={{padding:0.14}} minZoom={0.2}
                nodes={nodes} edges={edges} nodeTypes={nodeTypes} zoomOnScroll={false} preventScrolling={false}
                deleteKeyCode={null} edgesFocusable={false}
                onNodeClick={(_,n)=>select(n.id as Stage)}
                // reactflow 11 has no node key handler and only emits select changes for controlled nodes.
                onNodesChange={changes=>{for(const c of changes)if(c.type==='select' && c.selected){
                    select(c.id as Stage);if(keyboard.current)setFocusPanel(true);}}}
                onNodeDrag={(_,n)=>move(prev=>({...prev,[n.id]:n.position}))}
                isValidConnection={c=>c.source==='choice' && c.target==='context' && !c.targetHandle && exceptions.some(k=>k===c.sourceHandle)}
                onConnect={c=>{
                    const rule=exceptions.find(k=>k===c.sourceHandle);
                    if(c.source==='choice' && c.target==='context' && !c.targetHandle && rule){
                        select('choice');
                        change('choice',{directWhen:rule});
                    }
                }}>
                <Background/><Controls showInteractive={false} position="bottom-left"/>
            </ReactFlow>
        </div>
        <div ref={panel} className="space-y-2 text-xs">
            {draftError && <p role="alert">Fix the loop settings first: {draftError}</p>}
            {active==='trigger' && <div className="space-y-2">
                <p>Each message starts a turn.</p>
                <label className="grid max-w-xs gap-1">Stage deadline (ms)
                    <Input type="number" min={1} max={WORKSPACE_MAX_TURN_MS} step={1}
                        value={loop.turnBudgetMs??''} placeholder="Runtime default"
                        onChange={e=>change('trigger',{turnBudgetMs:e.target.value?e.target.valueAsNumber:null})}/>
                </label>
            </div>}
            {active==='choice' && <div className="space-y-2">
                <label className="grid gap-1">Route mode
                    <select className={selectClass} value={preset}
                        onChange={e=>change('choice',{mode:e.target.value as LoopSettings['mode']})}>
                        <option value="direct">Direct</option>
                        <option value="tools">Tool loop</option>
                        <option value="smart">Smart</option>
                    </select>
                </label>
                {tools?<label className="grid gap-1">Skip tools when
                    <select className={selectClass} value={loop.directWhen??'never'}
                        onChange={e=>change('choice',{directWhen:e.target.value as LoopSettings['directWhen']})}>
                        {Object.entries(rules).map(([k,v])=><option key={k} value={k}>{v}</option>)}
                    </select>
                    <span>Or drag First, Next or Image to Check context. A match skips tools and uses one model pass.</span>
                </label>:<p>Choose Smart or Tool loop with at least two passes to add a branch.</p>}
                {!visitor && preset==='smart' && tools && <label className="grid gap-1">Stage calculations
                    <select className={selectClass} value={loop.calculation??'auto'}
                        onChange={e=>change('choice',{calculation:e.target.value as LoopSettings['calculation']})}>
                        <option value="auto">Automatic</option>
                        <option value="exact">Use the built-in calculator</option>
                        <option value="model">Ask the model</option>
                    </select>
                </label>}
            </div>}
            {active==='retrieval' && <label className="grid gap-1">Skills
                <select value={loop.skillMode??'always'} className={selectClass}
                    onChange={e=>change('retrieval',{skillMode:e.target.value as LoopSettings['skillMode']})}>
                    <option value="always">All enabled</option><option value="relevant">Relevant</option><option value="off">Off</option>
                </select>
            </label>}
            {active==='context' && <div className="space-y-2">
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={loop.reusePrefix!==false}
                    onChange={e=>change('context',{reusePrefix:e.target.checked})}/> Reuse prompt prefix</label>
                <Button type="button" size="sm" variant="outline" onClick={event=>{
                    const allocation=event.currentTarget.closest('[data-studio-loop]')
                        ?.querySelector<HTMLDetailsElement>('details[data-context-allocation]');
                    if(!allocation) return openSettings();
                    allocation.open=true;
                    allocation.querySelector('summary')?.focus();
                }}>Context allocation</Button>
            </div>}
            {active==='inference' && <div className="space-y-2">
                <label className="grid max-w-xs gap-1">Stage model passes
                    <Input type="number" disabled={preset==='direct'} min={1} max={KERNEL_MAX_TOOL_STEPS} step={1}
                        value={preset==='direct'?1:loop.maxModelPasses??''} placeholder={String((loop.maxToolSteps??WORKSPACE_DEFAULT_TOOL_CALLS)+1)}
                        onChange={e=>change('inference',{maxModelPasses:e.target.value?e.target.valueAsNumber:null})}/>
                </label>
                <label className="grid gap-1">Stage tool mode
                    <select className={selectClass} value={loop.toolCalling??'auto'}
                        onChange={e=>change('inference',{toolCalling:e.target.value as LoopSettings['toolCalling']})}>
                        <option value="auto">Automatic</option>
                        <option value="native">Native</option>
                        <option value="text">Text</option>
                    </select>
                </label>
                <label className="grid gap-1">Browser Qwen reasoning
                    <select className={selectClass} value={loop.thinking??'default'}
                        onChange={e=>change('inference',{thinking:e.target.value as LoopSettings['thinking']})}>
                        <option value="default">Use browser settings</option><option value="adaptive">Adaptive</option><option value="off">Off</option>
                    </select>
                </label>
            </div>}
            {active==='action' && <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                    <Button type="button" size="sm" variant="outline" onClick={openTools}>Available tools</Button>
                    <label className="flex items-center gap-1.5"><input type="checkbox" disabled={visitor} checked={loop.writePolicy==='deny'}
                        onChange={e=>change('action',{writePolicy:e.target.checked?'deny':'review'})}/> Read only</label>
                </div>
                <label className="grid max-w-xs gap-1">Stage tool call limit
                    <Input type="number" min={1} max={WORKSPACE_MAX_TOOL_CALLS} step={1}
                        value={loop.maxToolSteps??''} placeholder={String(WORKSPACE_DEFAULT_TOOL_CALLS)}
                        onChange={e=>change('action',{maxToolSteps:e.target.value?e.target.valueAsNumber:null})}/>
                </label>
                <label className="flex flex-wrap items-center gap-2">Extra attempts for unavailable reads
                    <select className={selectClass} value={loop.readRetries??0}
                        onChange={e=>change('action',{readRetries:Number(e.target.value)})}>
                        <option value={0}>None</option><option value={1}>Once</option><option value={2}>Twice</option>
                    </select>
                </label>
                <label className="grid gap-1">If a read is still unavailable
                    <select className={selectClass} value={loop.readFailure??'error'}
                        onChange={e=>change('action',{readFailure:e.target.value==='explain'?'explain':'error'})}>
                        <option value="error">Report the error</option>
                        <option value="explain">Let the agent explain what it couldn’t read</option>
                    </select>
                </label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={loop.parallelReads===true}
                    onChange={e=>change('action',{parallelReads:e.target.checked})}/> Run independent reads together</label>
                <p>{visitor?'Writes are disabled.':'Writes require approval. Changes are never retried.'} The loop stops at the call, pass or time limit.</p>
            </div>}
            {visitor && active==='reply' && <p>Public replies only. No transfer to workspace agents or fallback providers.</p>}
            {!visitor && active==='reply' && <div className="space-y-2">
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={!!loop.views}
                    onChange={e=>change('reply',{views:e.target.checked})}/> Allow visual replies</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={loop.handoff==='ask'}
                    onChange={e=>change('reply',{handoff:e.target.checked?'ask':'off'})}/> Offer a hosted second opinion after a reply</label>
                {loop.handoff==='ask' && <Suspense fallback={<p>Loading destinations…</p>}>
                    <FallbackModels value={loop.fallbackModels??[]} onChange={fallbackModels=>change('reply',{fallbackModels})}/>
                </Suspense>}
                <details className="py-1" open={recoveryOpen} onToggle={e=>setRecoveryOpen(e.currentTarget.open)}>
                    <summary className="cursor-pointer">After a failed reply · {loop.recoveryModels?.length||'Off'}</summary>
                    {recoveryOpen && <Suspense fallback={<p>Loading fallback models…</p>}>
                        <FallbackModels recovery value={loop.recoveryModels??[]} onChange={recoveryModels=>change('reply',{recoveryModels})}/>
                    </Suspense>}
                </details>
            </div>}
            {error && <p role="alert">{error}</p>}
        </div>
        {event && replay ? <div className="space-y-1 border-t pt-2 text-xs">
            <div className="flex justify-between"><strong>Last test · {replay.path}</strong><span>{replay.outcome??'Running'}</span></div>
            <input className="w-full" type="range" min={0} max={events.length-1} value={index} aria-label="Replay test events"
                onChange={e=>seek({replay,index:e.target.valueAsNumber})}/>
            <output className="block">{index+1}/{events.length} · {names[event.stage]} · {event.label} · {event.at} ms from start
                {event.elapsed!=null && ' · '+event.elapsed+' ms interval'}
                {event.usage ? ' · '+event.usage : event.stage==='inference' ? ' · usage unavailable' : ''}</output>
            <p className="text-muted-foreground">Intervals run to the next event or reported pass usage. They can include network time. Replay makes no requests.</p>
        </div>:<p className="text-xs text-muted-foreground">Run Test with these loop settings to see the path. Layout changes stay in this editor.</p>}
    </div>;
}
