import { useState } from 'react';
import { contextDefaults, contextSections, type ContextSection, type SectionRule, type WorkspaceContext } from '@frontbase/agent/control-plane';

const names = {
    recent: 'Recent exchanges', retrieved: 'Retrieved notes', application: 'Application references',
    working: 'Working summary', core: 'Core memory', tools: 'Tool schemas',
};
const input='min-w-0 w-full rounded-md border bg-background px-2 py-1.5 text-sm';
const field='grid min-w-0 gap-1 text-sm';

export function ContextAllocationSettings({context={},onChange}:{
    context?:WorkspaceContext;
    onChange:(value:WorkspaceContext)=>void;
}) {
    const [section,setSection]=useState<ContextSection>('recent');
    const custom=context.allocation?.mode==='custom'?context.allocation:null;
    const window=context.budget ?? 4096;
    const rule=custom?.sections[section] ?? {};
    const base=contextDefaults[section];
    const percent=rule.percent!==undefined;
    function update(patch:SectionRule) {
        if(!custom) return;
        const revised={...rule,...patch};
        for (const key of Object.keys(revised) as (keyof SectionRule)[]) {
            if (revised[key]===undefined) delete revised[key];
        }
        onChange({...context,allocation:{...custom,sections:{...custom.sections,[section]:revised}}});
    }
    function numeric(label:string,key:'min'|'max'|'priority'|'fixed'|'percent',fallback:number) {
        return <label className={field}>{label}
            <input className={input} type="number" min={0} max={key==='percent'||key==='priority'?100:32768}
                step={key==='percent'?'any':1} value={rule[key]??''} placeholder={String(fallback)}
                onChange={e=>update({[key]:e.target.value===''?(key==='percent'?0:undefined):e.target.valueAsNumber})}/>
        </label>;
    }
    return <details data-context-allocation className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer font-medium">Context allocation · {custom?'Custom':'Smart'}</summary>
        <div className="mt-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
                <label className={field}>Allocation mode
                    <select className={input} value={custom?'custom':'smart'}
                        onChange={e=>onChange({...context,allocation:e.target.value==='smart'?{mode:'smart'}:{mode:'custom',sections:{}}})}>
                        <option value="smart">Smart</option><option value="custom">Custom</option>
                    </select>
                </label>
                <label className={field}>Profile window limit
                    <select className={input} value={context.budget??''} onChange={e=>{
                        const next={...context};
                        if(e.target.value) next.budget=Number(e.target.value);
                        else delete next.budget;
                        onChange(next);
                    }}>
                        <option value="">Use runtime limit</option>
                        {[4,8,16,32].map(n=><option key={n} value={n*1024}>{n}K</option>)}
                    </select>
                </label>
            </div>
            <label className="flex items-center gap-2"><input type="checkbox" checked={context.compact!==false}
                onChange={e=>onChange({...context,compact:e.target.checked})}/>Compact at 60% to leave room for the next step</label>
            <p className="text-xs text-muted-foreground">
                {context.budget?'At '+window.toLocaleString()+' tokens':'For example, at 4K'}, {context.compact!==false&&
                    'shortening starts at '+Math.ceil(window*.6).toLocaleString()+' tokens and '}input stops at {Math.floor(window*.75).toLocaleString()} (75%).
                A smaller runtime window or larger reserves can lower these limits. Saved chats stay intact.
            </p>
            {custom&&<>
                <fieldset className="space-y-3 rounded-md border p-3">
                    <legend className="px-1 font-medium">Section rules</legend>
                    <label className={field}>Context section
                        <select className={input} value={section} onChange={e=>setSection(e.target.value as ContextSection)}>
                            {contextSections.map(key=><option key={key} value={key}>{names[key]}</option>)}
                        </select>
                    </label>
                    {section==='tools'?<p className="text-xs text-muted-foreground">The selected schemas must fit together. A lower maximum can block a turn.</p>:
                        <p className="text-xs text-muted-foreground">Applies when this section is supplied. Empty sections leave room for others. Higher priorities go first.</p>}
                    <div className="grid gap-3 sm:grid-cols-2">
                        <label className={field}>Target unit
                            <select className={input} value={percent?'percent':'fixed'} onChange={e=>update(e.target.value==='percent'
                                ?{fixed:undefined,percent:Math.min(100,Math.round((rule.fixed??base.fixed)*1000/window)/10)}
                                :{percent:undefined,fixed:Math.floor((rule.percent??0)*window/100)})}>
                                <option value="fixed">Tokens</option><option value="percent">% of window</option>
                            </select>
                        </label>
                        {percent?numeric('Target %','percent',0):numeric('Target tokens','fixed',base.fixed)}
                        {numeric('Minimum tokens','min',0)}
                        {numeric('Maximum tokens','max',window)}
                        {numeric('Priority (0–100)','priority',base.priority)}
                        {section!=='tools'&&<label className={field}>Keep first
                            <select className={input} value={rule.keep??base.keep} onChange={e=>update({keep:e.target.value as SectionRule['keep']})}>
                                <option value="newest">Newest</option><option value="oldest">Oldest</option>
                                {section!=='recent'&&<option value="ranked">Most relevant</option>}
                            </select>
                        </label>}
                    </div>
                    <label className="flex items-center gap-2"><input type="checkbox" checked={rule.borrow!==false}
                        onChange={e=>update({borrow:e.target.checked})}/>Borrow unused room up to the maximum</label>
                </fieldset>
                <div className="grid gap-3 sm:grid-cols-2">
                    {(['reasoningReserve','toolReserve'] as const).map(key=><label key={key} className={field}>
                        {key==='reasoningReserve'?'Extra reasoning reserve':'Next tool result reserve'}
                        <input className={input} type="number" min={0} max={32768} value={custom[key]??''}
                            placeholder={key==='reasoningReserve'?'0':'600'} onChange={e=>{
                                const next={...custom};
                                if(e.target.value==='')delete next[key];
                                else next[key]=e.target.valueAsNumber;
                                onChange({...context,allocation:next});
                            }}/>
                    </label>)}
                </div>
            </>}
        </div>
    </details>;
}
