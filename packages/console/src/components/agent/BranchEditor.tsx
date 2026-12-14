import { useEffect, useRef, useState } from 'react';
import ReactFlow, { Background, Controls, MarkerType } from 'reactflow';
import 'reactflow/dist/style.css';
import type { LoopSettings } from '@frontbase/agent/control-plane';

const rules = { never:'No exception', image:'An image is attached', first:'First message in context', followup:'A follow-up in context' } as const;
type Props = { loop?: LoopSettings; update: (patch:LoopSettings)=>void; onSelect:(step:'context'|'model'|'access'|'reply')=>void };

/** A projection of the published branch policy. No separate node or edge state. */
export default function BranchEditor({loop,update,onSelect}:Props) {
    const panel = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    useEffect(() => {
        if (!panel.current || typeof ResizeObserver === 'undefined') return;
        const resize = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
        resize.observe(panel.current);
        return () => resize.disconnect();
    }, []);
    const rule = loop?.directWhen ?? 'never';
    const model = loop?.mode === 'tools' ? 'Tool loop' : 'Smart';
    const node=(id:string,label:string,x:number,y:number,type?:string)=>({
        id,type,data:{label},position:{x,y},style:{borderRadius:10,width:175,padding:10,background:'hsl(var(--background))',color:'hsl(var(--foreground))'}
    });
    const nodes=[node('context',rules[rule],110,0,'input'),node('model',model,0,95),
        node('access','Check access',0,185),node('reply','Direct reply',220,95,'output')];
    const edge=(source:string,target:string,label:string)=>({
        id:source+target,source,target,label,markerEnd:{type:MarkerType.ArrowClosed},
        labelStyle:{fontSize:11},type:'smoothstep'
    });
    const edges=[edge('context','model',rule==='never'?'Always':'No'),edge('model','access','Tool request'),
        ...(rule==='never'?[]:[edge('context','reply','Yes')])];
    return <div className="space-y-2 rounded-lg border p-3">
        <label className="grid gap-1">Skip tools when
            <select className="h-9 rounded-md border bg-background px-2" value={rule}
                onChange={e=>update({directWhen:e.target.value as LoopSettings['directWhen']})}>
                {Object.entries(rules).map(([key,value])=><option key={key} value={key}>{value}</option>)}
            </select>
        </label>
        <div ref={panel} className="h-64 overflow-hidden rounded-md bg-muted">
            <ReactFlow nodes={rule==='never'?nodes.slice(0,3):nodes} edges={edges} fitView
                key={rule+width} nodesDraggable={false} nodesConnectable={false} zoomOnScroll={false} preventScrolling={false}
                onNodeClick={(_,n)=>onSelect(n.id as Parameters<Props['onSelect']>[0])}>
                <Background/><Controls position="bottom-right" showInteractive={false}/>
            </ReactFlow>
        </div>
        <p className="text-xs text-muted-foreground">The branch checks the history included in the request. A match disables tools for this turn only.</p>
    </div>;
}
