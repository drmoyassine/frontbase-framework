import { discoveryModes,type InspectionRoute } from '@frontbase/agent/control-plane';
import type { TestTrace } from './workspaceTestTrace';

const paths:Record<InspectionRoute, [string,string]> = {
    'page-count': ['Page count','Authorized pages · complete total'],
    calculation: ['Calculator','Integers from this message'],
    inline: ['Exact match','Record supplied in this message'],
    literal: ['Text extraction','Text in this message'],
    answer: ['Direct answer','This request'],
    clarify: ['Clarification','More information needed'],
    cancel: ['Cancelled','No further action'],
    deny: ['Request withheld','Access or request no longer valid'],
    review: ['Write review','Approval required before a change'],
    pages: ['Workspace read','Page list'],
    page: ['Workspace read','Selected page'],
    styles: ['Workspace read','Style list'],
    engines: ['Workspace read','Engine list'],
    clock: ['Clock','Date or time'],
    read: ['Workspace read','Permitted read'],
    references: ['Reference lookup','Selected references'],
    linked: ['Linked memory','Assigned memory'],
    missing: ['No match','Insufficient evidence'],
    model: ['Model reply','No independent source reported'],
};
const modes={smart:'Smart',direct:'Direct',tools:'Tool loop'};

export function WorkspaceTurnReport({trace,details}:{trace:TestTrace;details:boolean}) {
    const decision=trace.decision;
    if(!decision)return null;
    const {mode,branch,protocol,offered,calls,passes,deadline,output}=decision;
    const [label,source]=paths[decision.route];
    const tools=trace.steps.filter(step=>step.step==='tool').length;
    const elapsed=trace.totalMs;
    return <section aria-label="Turn details" className="space-y-2 rounded-lg border bg-background p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-1">
            <h4 className="text-sm font-medium">{decision.route==='model' && trace.outcome!=='complete'?'Model request':label}</h4>
            <span className="rounded bg-muted px-2 py-1">{modes[mode]}{branch?' · Branch':''}</span>
        </div>
        <p className="text-muted-foreground">{decision.route==='model'&&tools
            ? 'Tool activity recorded in Steps. The reply has no independent verification.' : source}</p>
        {decision.discovery && <p>{discoveryModes[decision.discovery]}</p>}
        {details && <dl className="space-y-1.5 tabular-nums">
            <div className="flex flex-wrap justify-between gap-1">
                <dt>Model passes</dt><dd>{passes ? (trace.passes?.length ?? 0)+' / '+passes : 'None required'}</dd>
            </div>
            {protocol!=='none' && <>
                {decision.source && <div className="flex flex-wrap justify-between gap-1"><dt>Instructions</dt><dd>{decision.source==='field-v2'?'Starter + field format v2':decision.source==='field-v1'?'Starter + field format v1':decision.source==='factory'?'Workspace starter':'Agent profile'}</dd></div>}
                {decision.template && <div className="flex flex-wrap justify-between gap-1"><dt>Chat template</dt><dd>{decision.template==='device'?'On-device model':decision.template==='hosted'?'Docker model':'Provider managed'}</dd></div>}
                {decision.requested && <div className="flex flex-wrap justify-between gap-1"><dt>Tool format</dt><dd>{decision.requested} → {protocol}</dd></div>}
                <div className="flex flex-wrap justify-between gap-1"><dt>Tools offered</dt><dd>{offered ? offered+' · '+protocol : 'None'}</dd></div>
                {!!calls && <div className="flex flex-wrap justify-between gap-1"><dt>Tool call limit</dt><dd>{calls}</dd></div>}
                <div className="flex flex-wrap justify-between gap-1"><dt>Reply limit</dt><dd>{output ? output+' tokens' : 'Model default'}</dd></div>
            </>}
            {!!trace.threads && <div className="flex flex-wrap justify-between gap-1"><dt>CPU threads</dt><dd>{trace.threads}</dd></div>}
            {trace.thinking!==undefined && <div className="flex flex-wrap justify-between gap-1"><dt>Browser thinking</dt><dd>{trace.thinking?'On':'Off'}</dd></div>}
            <div className="flex flex-wrap justify-between gap-1"><dt>Turn deadline</dt><dd>{deadline?deadline.toLocaleString()+' ms':'Runtime default'}</dd></div>
            {elapsed!=null && <div className="flex flex-wrap justify-between gap-1">
                <dt>Elapsed · {trace.outcome}</dt><dd>{elapsed.toLocaleString()} ms</dd>
                {!!deadline && <progress aria-label="Elapsed time against deadline" value={Math.min(elapsed,deadline)} max={deadline} className="h-1 w-full"/>}
            </div>}
        </dl>}
    </section>;
}
