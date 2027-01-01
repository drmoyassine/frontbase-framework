import { Link } from 'react-router-dom';
import { browserModels } from '@frontbase/agent/browser-models';
import { deviceId, deviceModel, sourceLabel, useModelCatalog } from '../agent/workspaceModels';

export function AiCompute() {
    const {catalog, sources, preferred} = useModelCatalog(true);
    const selected = preferred ?? {source:deviceId,model:deviceModel};
    return <section aria-labelledby="compute-title" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
                <h2 id="compute-title" className="font-semibold">AI Compute</h2>
                <p className="text-sm text-muted-foreground">Model sources available to your workspace account. Each agent keeps its own permissions.</p>
            </div>
            <div className="flex flex-wrap gap-4 text-sm font-medium">
                <Link className="underline underline-offset-4" to="/settings?tab=accounts">Connected Accounts</Link>
                <Link className="underline underline-offset-4" to="/ai-agents">AI Agents</Link>
            </div>
        </div>
        {catalog.isLoading ? <p role="status">Checking model sources…</p>
            : catalog.isError ? <p role="alert">Model sources are unavailable. Check your connection and access.</p>
            : <>
                {!sources.some(s=>s.id===selected.source) &&
                    <p role="status">The saved source is unavailable. Choose another in AI Agents.</p>}
                <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {sources.map(source=>{
                        const local = source.id===deviceId;
                        const chosen = selected.source===source.id;
                        const active = chosen ? selected.model : undefined;
                        return <li className="min-w-0 space-y-2 rounded-lg border bg-card p-4 text-sm" key={source.id}>
                            <div className="flex flex-wrap items-start justify-between gap-2">
                                <h3 className="break-words font-medium">{local ? 'This browser' : sourceLabel(source)}</h3>
                                {chosen && <span className="rounded-full bg-muted px-2 py-0.5 text-xs">Workspace choice</span>}
                            </div>
                            <p className="text-muted-foreground">{local ? 'Local CPU · WebAssembly' : source.hosted ?
                                'Docker · '+(source.vision?'Image input enabled':'Text input') : 'Remote · '+source.kind}</p>
                            {local ? <ul className="space-y-1">{browserModels.map(p=>
                                <li key={p.id} className={p.model===active?'font-medium':'text-muted-foreground'}>
                                    {p.label}{p.model===active?' · Selected':''}
                                </li>)}</ul> : <p className="break-all">{source.model ?? active ?? 'Select a model in AI Agents'}</p>}
                        </li>;
                    })}
                </ul>
                <p className="text-xs text-muted-foreground">Selecting a source does not start a test. Review downloads and fallback models in AI Agents.</p>
            </>}
    </section>;
}
