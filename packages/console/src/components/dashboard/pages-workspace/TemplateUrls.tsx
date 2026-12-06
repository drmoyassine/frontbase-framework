import {SiteConfigurationForm} from '@/components/dashboard/settings/shared/SiteConfigurationForm';
import type {RecordIdentityRole} from '@/components/builder/directory/RecordIdentityFields';
import {RecordFieldPicker} from '@/components/builder/data-binding/RecordFieldPicker';
import type {ComponentDataBinding} from '@/hooks/data/useSimpleData';
import React,{useEffect,useState,useRef} from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Tabs,TabsList,TabsTrigger,TabsContent} from '@/components/ui/tabs';
import {TemplatePolicyFields,useTemplatePolicyColumns} from '@/components/builder/TemplatePolicyFields';
import {ConditionsEditor} from '@/components/builder/ConditionsEditor';
import {useRecordFields} from '@/hooks/data/useRecordFields';
import {resolveTemplatePolicy,templatePolicySchema,type TemplatePolicy,type TemplatePatch} from '@frontbase/edge-core/template-policy';

interface RecordUrl {identity:string;id:string|number;title:string;path:string;attached?:boolean}
interface Settings {pageId:string;name:string;role:string;revision:string;policy:TemplatePolicy;locale:string;records:RecordUrl[];columns:string[];binding?:{dataSourceId:string;tableName:string;sourceSchema?:string}}
type Target={kind:'record';identity:string}|{kind:'defaults'}|{kind:'rule';id:string};
export function TemplateUrls({pageId,name,onClose,onSaved,design,onContent,liveRecords,restoreFocus,initialSection='urls'}:{initialSection?:'urls'|'source';pageId:string;name:string;onClose:()=>void;onSaved:()=>void;design:()=>void;liveRecords?:boolean;restoreFocus?:()=>void;onContent?:(record:{id:string|number;title:string})=>void}){
    const [sourceOpen,setSourceOpen]=useState(initialSection==='source'),[sourceDirty,setSourceDirty]=useState(false);
    const [data,setData]=useState<Settings|null>(null),[policy,setPolicy]=useState<TemplatePolicy|null>(null),[error,setError]=useState(''),[saving,setSaving]=useState(false);
    const [search,setSearch]=useState(''),[target,setTarget]=useState<Target|null>(null),[locale,setLocale]=useState(''),[languages,setLanguages]=useState<string[]>([]),[selected,setSelected]=useState<string[]>([]),[page,setPage]=useState(0),[rules,setRules]=useState(false);
    const [view,setView]=useState<'urls'|'exceptions'|'choose'>('urls');
    const [liveResult,setLiveResult]=useState<{records:RecordUrl[];nextOffset:number|null}|null>(null);
    const [exceptionRecords,setExceptionRecords]=useState<RecordUrl[]>([]);
    const [offsets,setOffsets]=useState([0]);
    const [liveError,setLiveError]=useState(false);
    const [tab,setTab]=useState('overview'),[preview,setPreview]=useState<{title:string;description:string;canonical?:string;socialTitle?:string;socialDescription?:string;image?:string;structuredData?:object}|null>(null),[previewBusy,setPreviewBusy]=useState(false),[previewError,setPreviewError]=useState('');
    const previewTicket=useRef(0);
    useEffect(()=>{previewTicket.current++;setPreview(null);setPreviewBusy(false);setPreviewError('');},[locale,target,policy]);
    const {fields}=useRecordFields(data?.binding?.tableName,data?.binding?.dataSourceId,data?.binding?.sourceSchema);
    useEffect(()=>{let active=true;setData(null);setPolicy(null);setError('');
        fetch(`/api/project/template-urls/${encodeURIComponent(pageId)}/`,{credentials:'include'}).then(async response=>{if(!response.ok)throw Error('Could not load template URLs');const result=await response.json();templatePolicySchema.parse(result.policy);if(active){setData(result);setPolicy(result.policy);}}).catch(e=>{if(active)setError(e.message);});
        fetch('/api/project/translation-generation/',{credentials:'include'}).then(async response=>response.ok?response.json():null).then(result=>{if(active)setLanguages(result?.configuration?.targetLocales??[]);}).catch(()=>{});
        return()=>{active=false;};
    },[pageId]);
    const dirty=!!data&&!!policy&&JSON.stringify(data.policy)!==JSON.stringify(policy);
    const close=()=>{if(!dirty&&!sourceDirty||window.confirm('Discard unsaved template settings?'))onClose();};
    const role=data?.role;
    const collection=role==='institution'?'institutions':role==='program'?'programs':role==='article'?'articles':'pages';
    const offset=offsets[offsets.length-1]!;
    const liveBrowse=!!liveRecords&&view!=='exceptions';
    useEffect(()=>{
        if(!liveBrowse||!role||sourceOpen||rules||target)return;
        const controller=new AbortController();
        setLiveError(false);
        setLiveResult(null);
        const timer=setTimeout(async()=>{
            try{
                const query=new URLSearchParams({offset:String(offset),q:search.trim()});
                const response=await fetch(`/api/project/live-layout/records/${encodeURIComponent(pageId)}/?${query}`,{signal:controller.signal,credentials:'include'});
                if(!response.ok)throw Error();
                const result=await response.json() as {records:{id:string;title?:string;path:string}[];nextOffset:number|null};
                if(!controller.signal.aborted)setLiveResult({records:result.records.map(row=>({...row,title:row.title||row.path,identity:collection+':'+row.id})),nextOffset:result.nextOffset});
            }catch{if(!controller.signal.aborted)setLiveError(true);}
        },search?250:0);
        return()=>{clearTimeout(timer);controller.abort();};
    },[collection,liveBrowse,offset,pageId,role,rules,search,sourceOpen,target]);
    const records=data?.records??[];
    const exceptionIds=Object.keys(policy?.overrides??{});
    const exceptionQuery=new URLSearchParams(exceptionIds.slice(page*40,(page+1)*40).map(identity=>['id',identity.slice(collection.length+1)])).toString();
    useEffect(()=>{
        if(!liveRecords||view!=='exceptions'||!exceptionQuery)return;
        const controller=new AbortController();
        fetch(`/api/project/live-layout/records/${encodeURIComponent(pageId)}/?${exceptionQuery}`,{signal:controller.signal,credentials:'include'})
            .then(response=>{if(!response.ok)throw Error();return response.json();})
            .then(result=>{if(!controller.signal.aborted)setExceptionRecords(result.records.map((row:{id:string;title?:string;path:string})=>({...row,title:row.title||row.path,identity:collection+':'+row.id})));})
            .catch(()=>{if(!controller.signal.aborted)setExceptionRecords([]);});
        return()=>controller.abort();
    },[collection,exceptionQuery,liveRecords,pageId,view]);
    const known=new Map([...records,...exceptionRecords,...(liveResult?.records??[])].map(row=>[row.identity,row]));
    const exceptions=exceptionIds.map(identity=>known.get(identity)??{identity,id:identity.split(':')[1]!,title:identity,path:''});
    const matches=liveBrowse?liveResult?.records??[]:(view==='exceptions'?exceptions:records).filter(row=>(row.title+' '+row.path).toLowerCase().includes(search.toLowerCase()));
    const record=target?.kind==='record'?known.get(target.identity)??exceptions.find(row=>row.identity===target.identity):undefined;
    const rule=target?.kind==='rule'?policy?.rules.find(rule=>rule.id===target.id):undefined;
    const settings=target?.kind==='defaults'?policy?.defaults:target?.kind==='record'?policy?.overrides[target.identity]:rule?.settings;
    const patch=locale?settings?.locales?.[locale]??{}:settings?.values??{};
    const columns=useTemplatePolicyColumns(pageId,data?.role,[...(data?.columns??[]),...fields.map(field=>field.name)]);
    const updateSettings=(values:TemplatePatch)=>{if(!policy||!target)return;const next={values:settings?.values??{},...settings,...(locale?{locales:{...settings?.locales,[locale]:values}}:{values})};
        setPolicy(target.kind==='defaults'?{...policy,defaults:next}:target.kind==='record'?{...policy,overrides:{...policy.overrides,[target.identity]:next}}:{...policy,rules:policy.rules.map(rule=>rule.id===target.id?{...rule,settings:next}:rule)});
    };
    const effective=policy&&record?resolveTemplatePolicy(policy,record.identity,locale||data!.locale,{id:record.id,title:record.title,originalPath:record.path},{recordId:record.id,path:record.path,attached:record.attached??false}):null;
    async function updatePreview(){if(!data||!policy||!record)return;const ticket=++previewTicket.current;setPreviewBusy(true);setPreviewError('');
        try{const response=await fetch(`/api/project/template-urls/${encodeURIComponent(pageId)}/preview/`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:data.revision,policy,identity:record.identity,path:record.path,locale:locale||data.locale})});const result=await response.json();if(!response.ok)throw Error(result.detail??'Preview unavailable');if(ticket===previewTicket.current)setPreview(result);}
        catch(error){if(ticket===previewTicket.current)setPreviewError(error instanceof Error?error.message:'Preview unavailable');}finally{if(ticket===previewTicket.current)setPreviewBusy(false);}
    }
    async function save(){if(!data||!policy)return;const parsed=templatePolicySchema.safeParse(policy);if(!parsed.success){setError('Check incomplete conditions and unsupported bindings before saving.');return;}
        setSaving(true);setError('');try{const response=await fetch(`/api/project/template-urls/${encodeURIComponent(pageId)}/`,{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:data.revision,policy:parsed.data})});if(!response.ok){const result=await response.json();throw Error(result.detail??'Could not save');}const result=await response.json();setData(result);setPolicy(result.policy);onSaved();}catch(e){setError(e instanceof Error?e.message:'Could not save');}finally{setSaving(false);}}
    const openRecord=(identity:string)=>{setTarget({kind:'record',identity});setTab(view==='urls'?'overview':'exceptions');};
    const browse=(next:typeof view)=>{setView(next);setSelected([]);setTarget(null);setRules(false);setSearch('');setPage(0);setOffsets([0]);};
    return <Dialog open onOpenChange={open=>{if(!open)close();}}><DialogContent className="flex max-h-[90dvh] w-[calc(100%_-_1rem)] max-w-3xl flex-col overflow-hidden" onCloseAutoFocus={event=>{if(restoreFocus){event.preventDefault();restoreFocus();}}} onInteractOutside={event=>{if(dirty||sourceDirty){event.preventDefault();close();}}}>
        <DialogHeader className="pr-6"><DialogTitle>{name} URLs</DialogTitle><DialogDescription>Manage public URLs, template defaults and individual exceptions.</DialogDescription></DialogHeader>
        {error&&<p role="alert" className="rounded border border-destructive p-3 text-sm">{error}</p>}
        {!data||!policy?<p>Loading template URLs…</p>:<>
        <div className="flex flex-wrap items-center gap-2">{['institution','program','article'].includes(data.role)&&<Button size="sm" variant="outline" aria-pressed={sourceOpen} onClick={()=>{if(!sourceDirty||window.confirm('Discard unsaved record URL fields?')){setSourceOpen(!sourceOpen);setSourceDirty(false);}}}>Record source &amp; URLs</Button>}<Button size="sm" variant="outline" disabled={sourceOpen} onClick={()=>browse('urls')}>URLs</Button><Button disabled={sourceOpen} size="sm" variant="outline" onClick={()=>{setTarget({kind:'defaults'});setTab('seo');setRules(false);}}>Template defaults</Button><Button size="sm" variant="outline" disabled={sourceOpen} onClick={()=>browse('exceptions')}>Exceptions ({exceptions.length})</Button><Button disabled={sourceOpen} size="sm" variant="outline" onClick={()=>{setTarget(null);setRules(!rules);}}>Rules ({policy.rules.length})</Button><Button size="sm" variant="ghost" onClick={()=>{if(!dirty&&!sourceDirty||window.confirm('Discard unsaved template settings?'))design();}}>Edit design</Button></div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {sourceOpen?<SiteConfigurationForm identityRole={data.role as RecordIdentityRole} onDirtyChange={setSourceDirty} onSaved={onSaved}/>:target?<div className="space-y-4"><Button size="sm" variant="ghost" onClick={()=>{if(view==='choose')browse('exceptions');else setTarget(null);}}>← Back</Button>
            <h3 className="break-words text-lg font-semibold">{target.kind==='defaults'?'Template defaults':record?.title??rule?.name}</h3>
            <div className="flex flex-wrap items-center gap-2"><label className="text-sm">Editing language <select aria-label="Editing language" className="ml-2 rounded border bg-background p-2" value={locale} onChange={e=>setLocale(e.target.value)}><option value="">All languages</option>{[...new Set([data.locale,...languages,...Object.keys(settings?.locales??{})])].map(language=><option key={language} value={language}>{language}</option>)}</select></label>{record&&onContent&&<Button size="sm" variant="outline" onClick={()=>{if(!dirty||window.confirm('Discard unsaved template settings?'))onContent(record);}}>Edit source content</Button>}{record?.path&&<a className="text-sm underline" href={locale&&locale!==data.locale?`/${locale}${record.path}`:record.path} target="_blank" rel="noopener noreferrer">Preview page ↗</a>}</div>
            {rule&&<div className="space-y-3"><label className="block text-sm">Rule name<Input aria-label="Rule name" value={rule.name} onChange={e=>setPolicy({...policy,rules:policy.rules.map(row=>row.id===rule.id?{...row,name:e.target.value}:row)})}/></label><ConditionsEditor allowedGroups={['record','page']} value={rule.when} onChange={when=>setPolicy({...policy,rules:policy.rules.map(row=>row.id===rule.id?{...row,when:when??{all:[]}}:row)})}/></div>}
            <Tabs value={tab} onValueChange={setTab}><TabsList className="grid w-full grid-cols-3"><TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="seo">SEO</TabsTrigger><TabsTrigger value="exceptions">Exceptions</TabsTrigger></TabsList>
            <TabsContent value="overview" className="space-y-3 py-3"><p className="break-all text-sm">{record?.path??'Settings apply to records using this template.'}</p><p className="text-sm text-muted-foreground">{effective?.origin??'Template defaults → first matching rule → record override.'}</p>{effective?.values.notice&&<p dir="auto" className="rounded border p-3">{effective.values.notice}</p>}<p className="text-xs text-muted-foreground">Saving stages changes. Use the builder’s existing Review → Prepare → Publish flow to make them public.</p></TabsContent>
            <TabsContent value="seo" className="space-y-4 py-3"><>{data.binding&&<RecordFieldPicker browseOnly binding={data.binding as ComponentDataBinding} onChange={()=>{}}/>}<TemplatePolicyFields section="seo" showRecordDefaults={target?.kind==='defaults'&&!locale} value={patch} onChange={updateSettings} columns={columns}/></>{record&&(!liveRecords||known.has(record.identity))&&<details><summary className="cursor-pointer text-sm">Search preview</summary><Button size="sm" variant="outline" className="my-3" disabled={previewBusy} onClick={()=>void updatePreview()}>{previewBusy?'Resolving…':'Update preview'}</Button>{previewError&&<p role="alert" className="text-sm text-destructive">{previewError}</p>}<div dir="auto" className="mt-3 rounded border p-3"><p className="text-lg text-primary">{preview?.title??effective?.values.title??record.title}</p><p className="break-all text-xs text-muted-foreground">{preview?.canonical??record.path}</p><p className="mt-2 text-sm">{preview?.description??effective?.values.description??'Description inherited from the published record.'}</p></div>{preview&&<fieldset className="mt-3 space-y-1 rounded border p-3"><legend className="px-1 text-sm font-medium">Social sharing preview</legend><p dir="auto">{preview.socialTitle}</p><p dir="auto" className="text-sm">{preview.socialDescription}</p><p className="break-all text-xs text-muted-foreground">{preview.image||'No public social image'}</p></fieldset>}{preview?.structuredData && <details><summary>Structured data preview</summary><pre className="overflow-auto whitespace-pre-wrap">{JSON.stringify(preview.structuredData,null,2)}</pre></details>}<p className="mt-2 text-xs text-muted-foreground">Update preview resolves bindings through the existing record adapter and available published translations. It does not save or publish changes.</p></details>}</TabsContent>
            <TabsContent value="exceptions" className="py-3"><TemplatePolicyFields section="exceptions" value={patch} onChange={updateSettings} columns={columns}/></TabsContent></Tabs>
            {target.kind==='record'&&settings&&<Button variant="outline" onClick={()=>{const overrides={...policy.overrides};delete overrides[target.identity];setPolicy({...policy,overrides});}}>Reset record to inherited</Button>}
            {rule&&<Button variant="outline" onClick={()=>{setPolicy({...policy,rules:policy.rules.filter(row=>row.id!==rule.id)});setTarget(null);}}>Delete rule</Button>}
        </div>:rules?<div className="space-y-3"><h3 className="font-semibold">Reusable rules</h3><p className="text-sm text-muted-foreground">First matching rule wins. Conditions control presentation, not data access.</p>{policy.rules.map((rule,index)=><div key={rule.id} className="flex items-center gap-2 rounded border p-3"><button className="min-w-0 flex-1 break-words text-start" onClick={()=>{setTarget({kind:'rule',id:rule.id});setTab('exceptions');}}>{index+1}. {rule.name}</button><Button size="sm" variant="ghost" disabled={!index} aria-label={`Move ${rule.name} up`} onClick={()=>{const next=[...policy.rules];[next[index-1],next[index]]=[next[index],next[index-1]];setPolicy({...policy,rules:next});}}>↑</Button></div>)}<Button variant="outline" onClick={()=>{const id=crypto.randomUUID();setPolicy({...policy,rules:[...policy.rules,{id,name:'New rule',when:{left:{kind:'variable',path:'record.id'},operator:'is_set'},settings:{values:{}}}]});setTarget({kind:'rule',id});setTab('exceptions');}}>Add rule</Button></div>:<div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{view==='exceptions'?'Record exceptions':view==='choose'?'Choose a record':'Published URLs'}</h3>
                {view==='exceptions'?<Button size="sm" onClick={()=>browse('choose')}>Add exception</Button>:view==='choose'?<Button size="sm" variant="ghost" onClick={()=>browse('exceptions')}>Cancel</Button>:null}
            </div>
            {!(liveRecords&&view==='exceptions')&&<Input aria-label="Search template URLs" maxLength={100} placeholder={liveBrowse?'Search by record name…':'Search records or URLs…'} value={search} onChange={e=>{setSearch(e.target.value);setPage(0);setOffsets([0]);}}/>}
            {selected.length>0&&view==='urls'&&<div className="flex flex-wrap items-center gap-2 rounded border p-2 text-sm"><span>{selected.length} selected</span><Button size="sm" variant="outline" onClick={()=>{const overrides={...policy.overrides};for(const id of selected)overrides[id]={...overrides[id],values:{...overrides[id]?.values,indexing:'noindex'}};setPolicy({...policy,overrides});}}>Set no index</Button><Button size="sm" variant="ghost" onClick={()=>{const overrides={...policy.overrides};for(const id of selected)delete overrides[id];setPolicy({...policy,overrides});setSelected([]);}}>Reset to inherited</Button></div>}
            {liveBrowse&&liveError?<p role="alert">Published records could not be loaded.</p>:liveBrowse&&!liveResult?<p role="status">Loading published records…</p>:matches.length?<div className="overflow-x-auto rounded border">
                <table className="w-full table-fixed text-start text-sm">
                    <caption className="sr-only">{view==='exceptions'?'Record exceptions':'Published record URLs'}</caption>
                    <thead className="bg-muted/40"><tr><th scope="col" className="w-3/5 p-2 text-start">Record and URL</th><th scope="col" className="p-2 text-start">Settings</th></tr></thead>
                    <tbody>{(liveBrowse?matches:matches.slice(page*40,(page+1)*40)).map(row=><tr key={row.identity} className="border-t">
                        <th scope="row" className="p-2 text-start font-normal">
                            <div className="flex items-start gap-2">
                                {view==='urls'&&<input type="checkbox" className="mt-1 shrink-0" aria-label={`Select ${row.title}`} checked={selected.includes(row.identity)} onChange={e=>setSelected(e.target.checked?[...selected,row.identity]:selected.filter(id=>id!==row.identity))}/>}
                                <button type="button" className="min-w-0 break-words text-start font-medium underline underline-offset-2" onClick={()=>openRecord(row.identity)}>{row.title}{row.path&&row.path!==row.title&&<span className="block break-all text-xs font-normal text-muted-foreground">{row.path}</span>}</button>
                            </div>
                        </th>
                        <td className="p-2">{policy.overrides[row.identity]?'Customized':'Inherited'}</td>
                    </tr>)}</tbody>
                </table>
            </div>:<p className="text-sm text-muted-foreground">{view==='exceptions'?'No record exceptions match.':'No published records match.'}</p>}
            {liveBrowse?(offset>0||liveResult?.nextOffset!=null)&&<div className="flex justify-between gap-2"><Button size="sm" variant="outline" disabled={!offset||!liveResult} onClick={()=>setOffsets(offsets.slice(0,-1))}>Previous</Button><Button size="sm" variant="outline" disabled={liveResult?.nextOffset==null} onClick={()=>{if(liveResult?.nextOffset!=null)setOffsets([...offsets,liveResult.nextOffset]);}}>Next</Button></div>:matches.length>40&&<div className="flex items-center justify-between gap-2"><Button variant="outline" size="sm" disabled={!page} onClick={()=>setPage(page-1)}>Previous</Button><span className="text-xs">Page {page+1} of {Math.ceil(matches.length/40)}</span><Button variant="outline" size="sm" disabled={(page+1)*40>=matches.length} onClick={()=>setPage(page+1)}>Next</Button></div>}
        </div>}
        </div><div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"><p className="text-xs text-muted-foreground">{dirty||sourceDirty?'Unsaved changes':'Settings preserved · publication is separate'}</p><Button disabled={sourceOpen||!dirty||saving} onClick={()=>void save()}>{saving?'Saving…':'Save settings'}</Button></div>
        </>}
    </DialogContent></Dialog>;
}
