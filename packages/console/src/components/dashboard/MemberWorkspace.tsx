import React, {useEffect, useState} from 'react';
import {z} from 'zod';
import {ExternalLink, FileText, LogOut, Plus, RefreshCw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {ControlHint, HelpLabel} from '@/components/ui/context-help';
import {Input} from '@/components/ui/input';
import {
    prepareLayouts, publishReviewedLayout, readPublication, readPublicationState, type PublicationState,
} from '@/components/builder/directory/layoutPublicationClient';

const access = z.object({grants:z.string().regex(/^(?:r(?:wp?)?a?|a)$/)});
const pageId = z.string().regex(/^[a-zA-Z0-9_-]+$/);
const catalog = z.object({
    pages:z.array(z.object({id:pageId,name:z.string(),slug:z.string()})),
    revision:z.number().int().positive().nullable(),
});
const summary = z.object({
    from:z.string(),through:z.string(),requests:z.number(),views:z.number(),crawlers:z.number(),errors:z.number(),truncated:z.boolean(),
});
type Page = z.infer<typeof catalog>['pages'][number];
type State = {grants:string; site?:z.infer<typeof catalog>; traffic?:z.infer<typeof summary>};
type Review = {page:Page; hash:string; pointer:NonNullable<PublicationState['pointer']>; locales:string[]};

const issue = (error:unknown) => error instanceof Error && !(error instanceof z.ZodError)
    ? error.message : 'Could not verify this workspace. Refresh to check your access.';

function TrafficSummary({data}:{data:NonNullable<State['traffic']>}) {
    const metrics = [
        ['Requests', data.requests, 'Published layout requests, including crawlers.'],
        ['Page responses', data.views, 'Requests that returned HTTP 200.'],
        ['Crawler requests', data.crawlers, 'Based on the reported user agent. Other automation may be missed.'],
        ['Server errors', data.errors, 'Responses with a status code from 500 to 599.'],
    ] as const;
    return <section aria-label="Traffic summary">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Traffic</h2>
            <span className="text-sm text-muted-foreground">{data.from} – {data.through} UTC {data.truncated && '· Partial results'}</span>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {metrics.map(([label,value,help])=><div key={label} className="min-w-0 rounded-xl border bg-card p-4">
                <HelpLabel label={label} text={help} className="inline-flex items-center gap-1 text-sm text-muted-foreground"/>
                <p className="mt-2 break-words text-2xl font-semibold tabular-nums">{value.toLocaleString()}</p>
            </div>)}
        </div>
    </section>;
}

export function MemberWorkspace({email,onLogout}:{email:string;onLogout:()=>Promise<void>}) {
    const [data,setData]=useState<State>();
    const [version,refresh]=useState(0);
    const [status,setStatus]=useState('');
    const [error,setError]=useState('');
    const [busy,setBusy]=useState(false);
    const [adding,setAdding]=useState(false);
    const [review,setReview]=useState<Review>();
    const [path,setPath]=useState('/');
    const [confirmed,setConfirmed]=useState(false);
    useEffect(()=>{
        const controller = new AbortController();
        const get = (url:string)=>readPublication(url,undefined,controller.signal);
        async function load() {
            const {grants} = access.parse(await get('/api/team/access'));
            const [site,traffic] = await Promise.all([
                grants.includes('r') ? get('/api/team/pages').then(value=>catalog.parse(value)) : undefined,
                grants.includes('a') ? get('/api/visitors/summary').then(value=>summary.parse(value)) : undefined,
            ]);
            if (!controller.signal.aborted) setData({grants,site,traffic});
        }
        void load().catch(reason=>{if (!controller.signal.aborted) setError(issue(reason));});
        return ()=>controller.abort();
    },[version]);

    function reload(message='') {
        setData(undefined); setError(''); setReview(undefined); setAdding(false);
        setStatus(message); refresh(n=>n+1);
    }
    async function act(run:()=>Promise<void>) {
        if (busy) return;
        setBusy(true); setStatus(''); setError('');
        try { await run(); }
        catch (reason) { setError(issue(reason)); }
        finally { setBusy(false); }
    }
    async function create(form:HTMLFormElement) {
        const name=(form.elements.namedItem('name') as HTMLInputElement).value.trim();
        const slug=(form.elements.namedItem('slug') as HTMLInputElement).value.trim();
        if (!name || !slug) throw Error('Enter a page name and slug.');
        await readPublication('/api/team/pages',{name,slug});
        reload('Private draft created. Choose Edit to open the Builder.');
    }
    async function prepare(page:Page) {
        const revision=data?.site?.revision;
        if (!revision) throw Error('Ask an administrator to configure the site first.');
        const current=await readPublicationState();
        if (!current.pointer || !current.pageIds.includes(page.id))
            throw Error('An administrator must add this page to the published site first.');
        const hash=await prepareLayouts([page.id],current.locales,revision,current.pointer.hash);
        const slug=page.slug.replace(/^\/+|\/+$/g,'');
        setPath(slug ? '/'+slug+'/' : '/');
        setConfirmed(false);
        setReview({page,hash,pointer:current.pointer,locales:current.locales});
    }
    async function publish() {
        if (!review || !confirmed) return;
        const current=await publishReviewedLayout(review.hash,review.pointer);
        if (current.pointer?.hash!==review.hash) {
            setReview(undefined);
            throw Error('Publication could not be confirmed. Refresh and review the saved page again.');
        }
        reload('Layout published.');
    }

    return <main className="mx-auto max-w-5xl space-y-7 px-4 py-8 sm:px-8">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-6">
            <div className="min-w-0">
                <h1 className="text-2xl font-semibold">Team workspace</h1>
                <p className="mt-1 break-all text-sm text-muted-foreground">{email}</p>
            </div>
            <div className="flex gap-2">
                <ControlHint text="Check access and reload your workspace.">
                    <Button variant="outline" disabled={busy} onClick={()=>reload()}><RefreshCw aria-hidden/> Refresh</Button>
                </ControlHint>
                <Button variant="outline" onClick={()=>void onLogout()}><LogOut aria-hidden/> Sign out</Button>
            </div>
        </header>
        {error && <p role="alert" className="rounded-lg border border-destructive p-3 text-sm">{error}</p>}
        {status && <p role="status">{status}</p>}
        {!data && !error && <p role="status">Checking workspace access…</p>}
        {data?.traffic && <TrafficSummary data={data.traffic}/>}
        {data?.site && <section aria-label="Pages" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Pages</h2>
                <div className="flex flex-wrap gap-2">
                    <Button variant="outline" asChild><a href="/" target="_blank" rel="noopener noreferrer">View site <ExternalLink aria-hidden/></a></Button>
                    {data.grants.includes('w') && !review && <Button disabled={busy} onClick={()=>setAdding(!adding)}>
                        {!adding && <Plus aria-hidden/>}{adding ? 'Cancel' : 'New draft'}
                    </Button>}
                </div>
            </div>
            {adding && <form className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
                onSubmit={event=>{event.preventDefault();const form=event.currentTarget;void act(()=>create(form));}}>
                <label className="space-y-2 text-sm">Page name<Input name="name" maxLength={120} required/></label>
                <label className="space-y-2 text-sm">URL slug<Input name="slug" required maxLength={80} placeholder="team-news" pattern="[a-z0-9]+(-[a-z0-9]+)*" title="Use lowercase letters, numbers and hyphens."/></label>
                <Button type="submit" disabled={busy}>Create private draft</Button>
            </form>}
            {review ? <div className="space-y-4 rounded-xl border bg-card p-4">
                <h3 className="break-words font-semibold">Review {review.page.name}</h3>
                <p className="text-sm">Publishing updates all pages that use this layout in {review.locales.join(', ')}.</p>
                <form className="flex flex-wrap items-end gap-2" onSubmit={event=>{
                    event.preventDefault();
                    setPath((event.currentTarget.elements.namedItem('path') as HTMLInputElement).value.trim());
                    setConfirmed(false);
                }}>
                    <label className="flex-1 space-y-1 text-sm">Preview path<Input name="path" defaultValue={path} required pattern="/.*" maxLength={2048}/></label>
                    <Button type="submit" variant="outline" disabled={busy}>Update preview</Button>
                </form>
                <iframe className="h-[44vh] w-full rounded border bg-white" title="Saved layout preview" sandbox="" referrerPolicy="no-referrer"
                    src={'/api/project/live-layout/render/?'+new URLSearchParams({hash:review.hash,path})}/>
                <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
                    I reviewed the saved layout and approve publishing it to the live site.
                </label>
                <div className="flex flex-wrap gap-2">
                    <Button disabled={!confirmed || busy} onClick={()=>void act(publish)}>Publish layout</Button>
                    <Button variant="outline" disabled={busy} onClick={()=>setReview(undefined)}>Back to pages</Button>
                </div>
            </div> : <ul className="divide-y rounded-xl border bg-card">
                {!data.site.pages.length && <li className="p-5 text-muted-foreground">No pages yet.</li>}
                {data.site.pages.map(page=><li key={page.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="flex min-w-0 items-center gap-3"><FileText className="size-5 shrink-0 text-muted-foreground" aria-hidden/>
                        <div className="min-w-0"><div className="break-words font-medium">{page.name}</div>
                            <p className="break-all text-sm text-muted-foreground">/{page.slug.replace(/^\/+/, '')}</p></div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {data.grants.includes('w') && <Button variant="outline" asChild><a href={'/builder/edit/'+encodeURIComponent(page.id)}>Edit</a></Button>}
                        {data.grants.includes('p') && <ControlHint text="Prepare a preview of this saved layout before updating a published page.">
                            <Button variant="outline" disabled={busy || adding} onClick={()=>void act(()=>prepare(page))}>Review</Button>
                        </ControlHint>}
                    </div>
                </li>)}
            </ul>}
        </section>}
    </main>;
}
