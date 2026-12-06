import React,{useEffect,useId} from 'react';
import {focusBindingSetting} from './BindingReadiness';
import {institutionSlugRouteSchema,programSlugRouteSchema,type DirectoryConfiguration} from '@frontbase/edge-core/directory/configuration';
import {useSavedViews} from '@/components/builder/data-binding/LiveSourceSelector';
import {useBindingColumns} from '@/hooks/data/useBindingColumns';
export type RecordIdentityRole='institution'|'program'|'article';
/** Edit the existing shared contract, never a second copy in the template layout. */
export function RecordIdentityFields({configuration,role,onChange}:{configuration:DirectoryConfiguration;role:RecordIdentityRole;onChange:(value:DirectoryConfiguration)=>void}) {
    const mapping=configuration.collections[role];
    const routeHint=useId();
    const program=role==='program';
    const routeKey=program?'programSlug':'institutionSlug';
    const slugRoute=configuration.routes[routeKey];
    const defaultPattern=program?'{institutionPath}{slug}/':'/{slug}/';
    const prefixedPattern=program?'{institutionPath}programs/{slug}/':'/institutions/{slug}/';
    const slugValid=slugRoute&&(program?programSlugRouteSchema:institutionSlugRouteSchema).safeParse(slugRoute).success;
    const setSlugRoute=(route:DirectoryConfiguration['routes']['institutionSlug'])=>{
        const routes={...configuration.routes};
        if(route)routes[routeKey]=route;
        else delete routes[routeKey];
        onChange({...configuration,routes});
    };
    useEffect(()=>{const id=window.location.hash.slice(1);if(id.startsWith('binding-collections-'+role+'-fields-'))focusBindingSetting(id);},[role]);
    const columns=useBindingColumns(mapping.table||undefined,configuration.datasourceId||undefined);
    const views=useSavedViews(configuration.datasourceId);
    const matchingViews=views.data?.filter(view=>view.target_table===mapping.table)??[];
    const selected=configuration.detailViews?.[role];
    const setView=(id:string)=>{
        const detailViews={...configuration.detailViews};
        if(id)detailViews[role]=id;
        else delete detailViews[role];
        onChange({...configuration,detailViews});
    };
    const identityFields={id:'Record ID field',title:'Public name field',originalPath:'Original URL field'} as const;
    const fieldKeys=['id','title','originalPath'] as const;
    const options=[...new Set([...columns.map(column=>column.name),...fieldKeys.map(key=>mapping.fields[key])].filter(Boolean))];
    return <div className="space-y-4">
        <p className="break-words text-sm">Source table: {mapping.table||'Not selected'}</p>
        <label className="block space-y-1 text-sm">Saved View
            <select className="w-full rounded border bg-background p-2" value={selected??''} disabled={!mapping.table||views.isPending} onChange={event=>setView(event.target.value)}>
                <option value="">Use existing collection scope</option>
                {selected&&!matchingViews.some(view=>view.id===selected)&&<option value={selected}>Saved View unavailable</option>}
                {matchingViews.map(view=><option key={view.id} value={view.id}>{view.name}{view.source_schema?' ('+view.source_schema+')':''}</option>)}
            </select>
        </label>
        {views.error&&<p role="alert">Saved Views could not be loaded. <button type="button" onClick={()=>void views.refetch()}>Retry</button></p>}
        <a className="text-sm underline" href={'/frontbase-admin/data-studio/saved-views'+(selected?'?view='+encodeURIComponent(selected):'')}>{selected?'Edit Saved View':'Browse Saved Views'}</a>
        {fieldKeys.map(field=><label key={field} className="block space-y-1 text-sm">{identityFields[field]}
            <select id={'binding-collections-'+role+'-fields-'+field} disabled={!mapping.table||!configuration.datasourceId} className="w-full rounded border bg-background p-2" value={mapping.fields[field]} onChange={event=>onChange({...configuration,collections:{...configuration.collections,[role]:{...mapping,fields:{...mapping.fields,[field]:event.target.value}}}})}>
                <option value="">Select a field</option>{options.map(name=><option key={name} value={name}>{name}</option>)}
            </select></label>)}
        {role!=='article'&&<fieldset className="space-y-3 rounded-md border p-3">
            <legend className="px-1 text-sm font-medium">New {role} URLs</legend>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!slugRoute}
                onChange={event=>setSlugRoute(event.target.checked?{field:columns.some(column=>column.name==='slug')?'slug':'',pattern:defaultPattern}:undefined)}/>
                Build a URL from a slug when the original URL is empty</label>
            {slugRoute&&<>
                <label className="block space-y-1 text-sm">Slug field
                    <select className="w-full rounded border bg-background p-2" required value={slugRoute.field}
                        onChange={event=>setSlugRoute({...slugRoute,field:event.target.value})}>
                        <option value="">Select a field</option>{[...new Set([...options,slugRoute.field].filter(Boolean))].map(name=><option key={name} value={name}>{name}</option>)}
                    </select>
                </label>
                <label className="block space-y-1 text-sm">Route pattern
                    <input className="w-full rounded border bg-background p-2" required maxLength={160} spellCheck={false}
                        aria-describedby={routeHint} value={slugRoute.pattern} onChange={event=>setSlugRoute({...slugRoute,pattern:event.target.value})}/>
                </label>
                <p id={routeHint} className="text-xs text-muted-foreground">Use <code>{defaultPattern}</code> or <code>{prefixedPattern}</code>.
                    {program&&<> The institution path uses the parent record’s public URL.</>}
                    {slugValid&&<> Example URL <code>{slugRoute.pattern.replace('{institutionPath}','/example-university/').replace('{slug}',program?'example-program':'example-university')}</code>.</>}</p>
            </>}
        </fieldset>}
        {mapping.table&&!columns.length&&<p className="text-sm text-muted-foreground">Field discovery is unavailable or empty. Existing selections are retained. Check the datasource connection before changing fields.</p>}
        <p className="text-sm text-muted-foreground">These fields identify records and preserve their original URLs. Changes remain drafts until reviewed publication. Existing publication filters and translations are preserved.</p>
    </div>;
}
