import React from 'react';
import { dateDetailFields, detailFieldLabels, detailTextFields, directoryQueryBindingSchema, directoryRecordBindingSchema, directoryBrowsingSchema, numericDetailFields } from '@frontbase/edge-core/directory/configuration';
import type { ComponentData } from '@/types/builder';

export function DirectoryBindingProperties({ node, update, layout }: { node: ComponentData; layout?: {content: ComponentData[]}; update: (key: string, value: unknown) => void }) {
    if (typeof node.props.directoryResultsFor === 'string') {
        const queryElements: ComponentData[] = [];
        const collect = (nodes: ComponentData[]) => {
            for (const child of nodes) {
                if (child.props.directoryQuery) queryElements.push(child);
                if (child.children) collect(child.children);
            }
        };
        collect(layout?.content ?? []);
        return <section className="space-y-2 rounded border p-3" aria-label="Directory result visibility">
            {node.type==='Text' && <label><input type="checkbox" checked={node.props.directoryResultCount===true} onChange={e=>update('directoryResultCount',e.target.checked)}/> Display total matching records</label>}
            <label className="block text-sm">Show when this element has results
                <select className="mt-1 w-full rounded border bg-background p-2" value={node.props.directoryResultsFor}
                    onChange={event => update('directoryResultsFor', event.target.value)}>
                    <option value="">Always show</option>
                    {queryElements.map(element => <option key={element.id} value={element.id}>{element.props._layerName || element.props.directoryQuery.queryId}</option>)}
                </select>
            </label>
        </section>;
    }
    const findControls=(nodes:ComponentData[]):Record<string,unknown>|undefined=>{for(const child of nodes){if(child.props.directoryBrowsing)return child.props.directoryBrowsing;const found=findControls(child.children||[]);if(found)return found;}};
    const controls=node.props.directoryControls??findControls(layout?.content||[])??{version:1,tabs:false,search:false,pagination:false};
    const browsing = directoryBrowsingSchema.safeParse(node.props.directoryBrowsing);
    if (browsing.success) return <section className="space-y-3 rounded border p-3" aria-label="Visitor browsing controls">
        <h3 className="font-medium">URL parameter controls</h3>
        <p className="text-sm">These are states of this page, not separate pages. Choose which visitor controls this element displays. Changes are saved with the page design and take effect after preparing/publishing it.</p>
        <dl className="space-y-1 text-xs text-muted-foreground"><div><dt className="inline font-mono">type</dt><dd className="inline"> â€” institution or program; switches the listing collection.</dd></div><div><dt className="inline font-mono">q</dt><dd className="inline"> â€” title search; also follows the shared Search setting.</dd></div><div><dt className="inline font-mono">page</dt><dd className="inline"> â€” result page, starting at 1.</dd></div></dl>
        <p className="text-xs text-muted-foreground">Parameter names are fixed for compatibility. Default collection and cards per page come from Page settings / Directory / Shared routes and contact values (legacy browsing defaults). Ordering and title matching use the same captured query in preview and public delivery.</p>
        {(['tabs', 'search', 'pagination', 'recordCount', 'sorting', 'filters'] as const).map(key => <label key={key} className="flex gap-2 text-sm"><input type="checkbox" checked={browsing.data[key] ?? false} onChange={e => update('directoryBrowsing', { ...browsing.data, [key]: e.target.checked })} />{({ tabs: 'Collection tabs (type)', search: 'Title search (q)', pagination: 'Pagination links (page)', recordCount:'Record count', sorting:'Visitor ordering', filters:'Title match filter' })[key]}</label>)}
    </section>;
    const query = directoryQueryBindingSchema.safeParse(node.props.directoryQuery);
    const record = directoryRecordBindingSchema.safeParse(node.props.recordBindings);
    const relatedSources: ComponentData[] = [];
    const collectRelated = (nodes: ComponentData[]) => {
        for (const item of nodes) {
            if (item.props.directoryQuery?.queryId === 'directory.institution.detail') relatedSources.push(item);
            if (item.children) collectRelated(item.children);
        }
    };
    if (record.success && node.props.recordBindings !== undefined) collectRelated(layout?.content ?? []);
    const relatedOptions = relatedSources.map(source => <option key={source.id} value={source.id}>{source.props._layerName || 'Institution detail'}</option>);
    if (query.success) {
        const binding = query.data; const detail = binding.queryId.endsWith('.detail');
        return <section className="space-y-3 rounded border p-3" aria-label="Directory query binding">
            <p className="text-sm">Canvas uses the published catalog when available. Design changes are drafts until published; preview search and ordering are configured below.</p>
            <p className="break-all text-sm font-medium">{binding.queryId}</p>
            <label className="block text-sm">{detail ? 'Original URL path to preview' : 'Title search'}<input className="mt-1 w-full rounded border bg-background p-2" aria-label={detail ? 'Directory preview path' : 'Directory preview title search'}
                value={detail ? (binding.params as { path: string }).path : (binding.params as { q?: string }).q || ''}
                onChange={e => update('directoryQuery', { ...binding, params: { ...binding.params, [detail ? 'path' : 'q']: e.target.value } })} /></label>
            {'institutionId' in binding.params && <p className="text-sm">Linked institution: {binding.params.institutionId}</p>}
            <label className="flex gap-2 text-sm">
                <input type="checkbox" checked={node.props.hideWhenNoRecords === true}
                    onChange={event => update('hideWhenNoRecords', event.target.checked)}/>Hide this element if no records match
            </label>
            {!detail && <>
                <fieldset className="space-y-2"><legend>Visitor controls</legend>{(['tabs','search','pagination','recordCount','sorting','filters'] as const).map(key=><label className="flex gap-2 text-sm" key={key}><input type="checkbox" checked={(controls as Record<string,boolean>)?.[key] ?? false} onChange={e=>update('directoryControls',{version:1,tabs:false,search:false,pagination:false,...controls,[key]:e.target.checked})}/>{{tabs:'Collection tabs',search:'Search',pagination:'Pagination',recordCount:'Record count',sorting:'Ordering',filters:'Title match filter'}[key]}</label>)}</fieldset>
                <label className="block text-sm">Pagination style<select aria-label="Repeater pagination style" className="mt-1 w-full rounded border bg-background p-2" value={controls.paginationMode || 'previous-next'} onChange={e=>update('directoryControls',{...controls,paginationMode:e.target.value})}><option value="previous-next">Previous / Next</option><option value="numbered">Page numbers</option></select></label>
                <label className="block text-sm">Pagination position<select aria-label="Repeater pagination position" className="mt-1 w-full rounded border bg-background p-2" value={controls.paginationPosition || 'top'} onChange={e=>update('directoryControls',{...controls,paginationPosition:e.target.value})}><option value="top">Above records</option><option value="bottom">Below records</option><option value="both">Above and below</option></select></label>
                <label className="block text-sm">Preview page<input aria-label="Repeater preview page" className="mt-1 w-full rounded border bg-background p-2" type="number" min={1} max={20000} value={Math.floor(((binding.params as {offset?:number}).offset||0)/((binding.params as {limit?:number}).limit||12))+1} onChange={e=>{const page=Number(e.target.value),offset=(page-1)*((binding.params as {limit?:number}).limit||12);if(Number.isInteger(page)&&page>=1&&offset<=19999)update('directoryQuery',{...binding,params:{...binding.params,offset}});}}/></label>
                <label className="block text-sm">Records per page<input aria-label="Repeater records per page" className="mt-1 w-full rounded border bg-background p-2" type="number" min={1} max={48} value={(binding.params as {limit?:number}).limit || 12} onChange={e=>{const limit=Number(e.target.value);if(Number.isInteger(limit)&&limit>=1&&limit<=48)update('directoryQuery',{...binding,params:{...binding.params,limit}});}}/></label>
                <p className="text-xs text-muted-foreground">The captured catalog's maximum page size remains the upper bound.</p>
                <label className="block text-sm">Default order<select aria-label="Repeater order" className="mt-1 w-full rounded border bg-background p-2" value={(binding.params as {sort?:string}).sort || 'title-asc'} onChange={e=>update('directoryQuery',{...binding,params:{...binding.params,sort:e.target.value}})}><option value="title-asc">Title A–Z</option><option value="title-desc">Title Z–A</option></select></label>
                <label className="block text-sm">Title match<select aria-label="Repeater title match" className="mt-1 w-full rounded border bg-background p-2" value={(binding.params as {match?:string}).match || 'contains'} onChange={e=>update('directoryQuery',{...binding,params:{...binding.params,match:e.target.value}})}><option value="contains">Contains</option><option value="startsWith">Starts with</option><option value="equals">Exact title</option></select></label>
                <label className="block text-sm">Display<select aria-label="Directory card display" className="mt-1 w-full rounded border bg-background p-2" value={node.props.layout || 'grid'} onChange={e => update('layout',e.target.value)}><option value="grid">Grid</option><option value="list">List</option></select></label>
                <label className="block text-sm">Columns<select aria-label="Directory card columns" className="mt-1 w-full rounded border bg-background p-2" value={node.props.columns || 3} onChange={e => update('columns',Number(e.target.value))}>{[1,2,3,4].map(n=><option key={n} value={n}>{n}</option>)}</select></label>
            </>}
        </section>;
    }
    if (record.success && node.props.recordBindings !== undefined) return <section className="space-y-2 rounded border p-3" aria-label="Directory record binding">
        {node.type==='Embed' && <label><input type="checkbox" checked={!!record.data.mapCoordinates} onChange={e=>update('recordBindings',{...record.data,mapCoordinates:e.target.checked||undefined})}/> Map from institution latitude and longitude</label>}
        {node.type==='Container' && !record.data.sectionText && <label><input type="checkbox" checked={!!record.data.socialProfiles} onChange={e=>update('recordBindings',{...record.data,socialProfiles:e.target.checked||undefined,includeWebsite:e.target.checked?record.data.includeWebsite:undefined})}/> Show mapped social profiles</label>}
        {record.data.socialProfiles && <label><input type="checkbox" checked={record.data.includeWebsite !== false} onChange={e=>update('recordBindings',{...record.data,includeWebsite:e.target.checked})}/> Include institution website</label>}
        <p className="text-sm font-medium">Field from the current directory record</p>
        {record.data.text && <label className="block text-sm">Text field<select aria-label="Directory text field" className="mt-1 w-full rounded border bg-background p-2" value={record.data.text}
            onChange={e => { const { format, fallbackText, ...rest } = record.data; update('recordBindings', { ...rest, text: e.target.value, ...(format === 'date' && dateDetailFields.some(field => field === e.target.value) || format === 'number' && numericDetailFields.some(field => field === e.target.value) ? { format } : {}), ...(e.target.value === 'body' && fallbackText ? { fallbackText } : {}) }); }}><option value="title">Title</option><option value="summary">Summary</option><option value="body">Full description</option><option value="byline">Byline</option><option value="publishedAt">Original publication date</option>
            {detailTextFields.map(field => <option key={field} value={field}>{detailFieldLabels[field]}</option>)}
        </select></label>}
        {!!relatedSources.length && (record.data.text || record.data.href) && <label className="block text-sm">Record source
            <select className="mt-1 w-full rounded border bg-background p-2" value={record.data.relatedQuery ?? ''} onChange={event => {
                const { relatedQuery, ...rest } = record.data;
                update('recordBindings', { ...rest, ...(event.target.value ? { relatedQuery: event.target.value } : {}) });
            }}><option value="">Current record</option>{relatedOptions}</select>
        </label>}
        {node.type === 'Badge' && <>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={node.props.splitValues===true} onChange={event=>update('splitValues',event.target.checked)}/>Show one badge per value</label>
            {node.props.splitValues && <label className="block text-sm">Value separator<input className="mt-1 w-full rounded border bg-background p-2" maxLength={10} value={node.props.valueSeparator ?? ','} onChange={event=>update('valueSeparator',event.target.value)}/></label>}
        </>}
        {record.data.sectionText && <label className="block text-sm">Show section when this record field has a value
            <select className="mt-1 w-full rounded border bg-background p-2" value={record.data.sectionText} onChange={event => {
                const { fallbackText, ...rest } = record.data;
                update('recordBindings', { ...rest, sectionText: event.target.value, ...(event.target.value === 'body' && fallbackText ? { fallbackText } : {}) });
            }}>
                <option value="body">Full description</option><option value="summary">Summary</option>
                {detailTextFields.map(field => <option key={field} value={field}>{detailFieldLabels[field]}</option>)}
            </select>
        </label>}
        {(record.data.text === 'body' || record.data.sectionText === 'body') && <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={record.data.fallbackText === 'summary'} onChange={event => {
                const { fallbackText, ...rest } = record.data;
                update('recordBindings', { ...rest, ...(event.target.checked ? { fallbackText: 'summary' } : {}) });
            }}/>Use the summary when the full description is empty
        </label>}
        {node.type === 'Gallery' && <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={record.data.media === 'gallery'} onChange={event => {
                const { media, ...rest } = record.data;
                update('recordBindings', { ...rest, ...(event.target.checked ? { media: 'gallery' } : {}) });
            }}/>Use the record gallery when available
        </label>}
        {dateDetailFields.some(field=>field===record.data.text) && <label className="block text-sm">Date display<select aria-label="Directory date display" className="mt-1 w-full rounded border bg-background p-2" value={record.data.format || 'raw'} onChange={e => { const { format, ...rest } = record.data; update('recordBindings', { ...rest, ...(e.target.value === 'date' ? { format: 'date' } : {}) }); }}><option value="raw">Original stored text</option><option value="date">Site language (UTC date)</option></select></label>}
        {numericDetailFields.some(field=>field===record.data.text) && <label className="block text-sm">Number display
            <select className="mt-1 w-full rounded border bg-background p-2" value={record.data.format || 'raw'} onChange={event=>{
                const { format, ...rest } = record.data;
                update('recordBindings', { ...rest, ...(event.target.value === 'number' ? { format: 'number' } : {}) });
            }}><option value="raw">Original value</option><option value="number">Group thousands with commas</option></select>
        </label>}
        {record.data.blocks && <p className="text-sm">Semantic article body. Edit canonical content through the review workflow when available; this template controls its placement.</p>}
        {record.data.src && <label className="block text-sm">Image field<select aria-label="Directory image field" className="mt-1 w-full rounded border bg-background p-2" value={record.data.src}
            onChange={e => update('recordBindings', { ...record.data, src: e.target.value })}><option value="cover">Cover image</option><option value="logo">Logo</option></select></label>}
        {record.data.src && !!relatedSources.length && <label className="block text-sm">Fallback cover source
            <select className="mt-1 w-full rounded border bg-background p-2" value={record.data.fallbackSrcQuery ?? ''} onChange={event=>{
                const { fallbackSrcQuery, ...rest } = record.data;
                update('recordBindings', { ...rest, ...(event.target.value ? { fallbackSrcQuery: event.target.value } : {}) });
            }}><option value="">No related cover</option>{relatedOptions}</select>
        </label>}
        {record.data.alt && <label className="block text-sm">Image alt text field<select aria-label="Directory image alt text field" className="mt-1 w-full rounded border bg-background p-2" value={record.data.alt} onChange={e=>{ const { altFallback, ...rest } = record.data; update('recordBindings',{...rest,alt:e.target.value,...(e.target.value === 'coverAlt' && altFallback ? { altFallback } : {})}); }}><option value="title">Record title</option><option value="coverAlt">Cover alt text</option></select></label>}
        {record.data.alt === 'coverAlt' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={record.data.altFallback==='title'} onChange={e=>{ const { altFallback, ...rest } = record.data; update('recordBindings',{...rest,...(e.target.checked ? { altFallback:'title' } : {})}); }}/>Use record title when cover alt text is empty</label>}
        {record.data.src && node.type === 'Image' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={record.data.hideWhenEmpty===true} onChange={e=>update('recordBindings',{...record.data,hideWhenEmpty:e.target.checked})}/>Hide when this record has no image</label>}
        {record.data.text && !record.data.href && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={record.data.hideWhenEmpty===true} onChange={e=>update('recordBindings',{...record.data,hideWhenEmpty:e.target.checked})}/>Hide when this field is empty</label>}
        {record.data.href && <p className="text-sm">Links use the original WordPress path.</p>}
        {record.data.href && <label className="block text-sm">Record link destination
            <select className="mt-1 w-full rounded border bg-background p-2" value={record.data.href} onChange={event => {
                const { hideWhenEmpty, ...rest } = record.data;
                update('recordBindings', { ...rest, href: event.target.value, ...(event.target.value === 'website' ? { hideWhenEmpty: hideWhenEmpty ?? true } : {}) });
            }}>
                <option value="originalPath">Original record URL</option><option value="website">Institution website</option>
            </select>
        </label>}
        {record.data.href === 'website' && <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={record.data.hideWhenEmpty === true}
                onChange={event => update('recordBindings', { ...record.data, hideWhenEmpty: event.target.checked })}/>Hide when the website is unavailable
        </label>}
        {record.data.href && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={record.data.ariaLabel==='title'} onChange={e=>{ const { ariaLabel, ...rest } = record.data; update('recordBindings',{...rest,...(e.target.checked ? { ariaLabel:'title' } : {})}); }}/>Include record title in link accessible name</label>}
        {record.data.href && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={node.props.target==='_blank'} onChange={event=>update('target',event.target.checked?'_blank':'_self')}/>Open in a new tab</label>}
    </section>;
    return null;
}
