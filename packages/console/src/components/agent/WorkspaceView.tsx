import { createStreamingParser } from '@openuidev/lang-core';
import { displayRows } from '@frontbase/agent/control-plane';
import {
    canProjectAsBarChart, GENERATIVE_VIEW_COMPONENTS, projectGenerativeTable,
    sanitizeViewPreferences, type GenerativeViewPreferences,
} from '@frontbase/ui-components';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { changeView } from './savedWorkspaceViews';
import { currentWorkspaceOffline } from '../../../../frontagent/src/offline/client';

const shape = { type:'object', properties:{title:{type:'string'},value:{type:'string'}}, required:['title','value'] };
const entries=Object.keys(GENERATIVE_VIEW_COMPONENTS);
const schema = {properties:Object.fromEntries(entries.map(name=>[name,{}])),
    $defs:Object.fromEntries(entries.map(name=>[name,shape]))};
// Control, bidi and line-separator characters never render. A title is one
// line. A Card or Metric value may break lines, so it keeps U+000A only.
const unsafe=/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const unsafeValue=/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

// A single bounded statement with two JSON strings. No state declarations,
// model-supplied actions, arbitrary component names, expressions, HTML or URLs.
export function parseWorkspaceView(raw:string, finished:boolean) {
    const text=raw.trim();
    const kind=/^root[ \t]*=[ \t]*(Card|Metric|Table|BarChart)[ \t]*\([ \t]*"/.exec(text)?.[1] as keyof typeof GENERATIVE_VIEW_COMPONENTS|undefined;
    if (!kind || raw.length>4096 || /[\r\n]/.test(text)) return;
    // Never display partial rows, numeric prefixes or a repaired final statement.
    if(!finished && kind!=='Card')return;
    let literal:string[]|undefined;
    let inString=false;
    for(let i=text.indexOf('(')+1;i<text.length;i++){
        const char=text[i];
        if(inString && char==='\\'){ i++; continue; }
        if(char==='"')inString=!inString;
        else if(!inString && !/[,\s)]/.test(char))return;
    }
    if(finished){
        if(!text.endsWith(')') || inString)return;
        try {
            const args=JSON.parse('['+text.slice(text.indexOf('(')+1,-1)+']');
            if(args.length!==2 || !args.every((item:unknown)=>typeof item==='string'))return;
            literal=args;
        }catch{return;}
    }
    try {
        const parsed=createStreamingParser(schema).set(text,finished);
        const root=parsed.root;
        if(!root || root.typeName!==kind || root.hasDynamicProps ||
            parsed.meta.errors.length || parsed.meta.statementCount!==1 || (finished && parsed.meta.incomplete))return;
        const {title,value}=root.props;
        if(typeof title!=='string' || !title.trim() || title.length>120 || typeof value!=='string' || value.length>2048)return;
        if(literal && (literal[0]!==title || literal[1]!==value))return;
        if(unsafe.test(title) || !value.trim() || unsafeValue.test(value))return;
        if(kind==='Table'||kind==='BarChart'){
            const data=displayRows(kind,value);
            if(!data)return;
            return {title,value,kind,data};
        }
        return {title,value,kind};
    } catch { return; }
}

export default function WorkspaceView({raw,finished,initialTitle,initialPrefs,onPrefsChange,pageMetric=false,owner,canSave=true}:{
    raw:string;finished:boolean;initialTitle?:string;initialPrefs?:GenerativeViewPreferences;
    onPrefsChange?:(prefs:GenerativeViewPreferences|undefined)=>void;
    pageMetric?:boolean;owner?:string;canSave?:boolean
}){
    const view=parseWorkspaceView(raw,finished);
    const [override,setOverride]=useState(initialTitle);
    const [prefs,setPrefs]=useState<GenerativeViewPreferences>(()=>sanitizeViewPreferences(initialPrefs)??{});
    const [subtitleDraft,setSubtitleDraft]=useState(()=>sanitizeViewPreferences(initialPrefs)?.subtitle??'');
    const [message,setMessage]=useState('');
    const [saving,setSaving]=useState(false);
    if(!view)return finished ? <p className="break-words">This view is incomplete or unsupported.</p>
        : <span role="status">Preparing view…</span>;
    const data=view.data;
    const title=(canSave?override:initialTitle) ?? view.title;
    const live=pageMetric && view.kind==='Metric' && view.title==='Accessible pages' && /^\d+$/.test(view.value);
    const db=currentWorkspaceOffline();
    const applyPrefs=(next:GenerativeViewPreferences)=>{
        const clean=sanitizeViewPreferences(next)??{};
        setPrefs(clean);
        setMessage('');
    };
    const savedNorm=JSON.stringify(sanitizeViewPreferences(initialPrefs)??{});
    const prefsDirty=JSON.stringify(prefs)!==savedNorm;
    const subtitle=prefs.subtitle;
    const projected=data?.kind==='Table'?projectGenerativeTable(data.headers,data.rows,prefs):undefined;
    const chartOption=projected?canProjectAsBarChart(projected.headers,projected.rows):undefined;
    const renderAsBars=data?.kind==='Table' && prefs.displayAs==='BarChart' && !!chartOption;
    const toggleSort=(columnIndex:number)=>{
        const nextDir=prefs.sortColumn===columnIndex && prefs.sortDir!=='desc'?'desc':'asc';
        applyPrefs({...prefs,sortColumn:columnIndex,sortDir:nextDir});
    };
    return <Card data-component={GENERATIVE_VIEW_COMPONENTS[view.kind]} className="min-w-0 max-w-full whitespace-normal break-words shadow-none">
        <CardHeader className="p-3">
            <CardTitle className="text-sm">{title}</CardTitle>
            {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </CardHeader>
        <CardContent className="space-y-2 p-3 pt-0">
            {finished && data?.kind==='Table' && <div className="flex flex-wrap items-center gap-2 text-xs">
                <input aria-label="Filter rows" className="min-w-0 flex-1 rounded border bg-background px-2 py-1" maxLength={60}
                    placeholder="Filter rows…" value={prefs.filter??''}
                    onChange={e=>{
                        const next={...prefs};
                        if(e.target.value.trim())next.filter=e.target.value;
                        else delete next.filter;
                        applyPrefs(next);
                    }}/>
                {chartOption && <button type="button" className="underline"
                    onClick={()=>applyPrefs({...prefs,displayAs:renderAsBars?'Table':'BarChart'})}>
                    {renderAsBars?'Show table':'Show bar chart'}
                </button>}
                {onPrefsChange && prefsDirty && <button type="button" className="underline"
                    onClick={()=>{onPrefsChange(Object.keys(prefs).length?prefs:undefined)}}>
                    Save display
                </button>}
                {projected && projected.matchedCount!==projected.totalCount &&
                    <span className="text-muted-foreground">{projected.matchedCount}/{projected.totalCount} rows</span>}
            </div>}
            {renderAsBars && chartOption ? <ul aria-label={title} className="space-y-2 text-xs">
                {chartOption.bars.map(bar=><li key={bar.label}>
                    <span className="block [overflow-wrap:anywhere]">{bar.label} · {bar.value}</span>
                    <meter className="block w-full" aria-hidden="true" min={0} max={chartOption.maximum} value={Number(bar.value)}/>
                </li>)}
            </ul> : projected ? <Table aria-label={title} tabIndex={0} className="table-fixed text-xs focus-visible:outline">
                <TableHeader><TableRow>{projected.headers.map((h,col)=><TableHead
                    aria-sort={prefs.sortColumn===col?(prefs.sortDir==='desc'?'descending':'ascending'):'none'}
                    className="px-1 [overflow-wrap:anywhere]" key={h} scope="col">
                    <button type="button" className="font-medium underline-offset-2 hover:underline"
                        onClick={()=>toggleSort(col)}>{h}{prefs.sortColumn===col?(prefs.sortDir==='desc'?' ↓':' ↑'):''}</button>
                </TableHead>)}</TableRow></TableHeader>
                <TableBody>{projected.rows.map((row,i)=><TableRow key={i}>
                    {row.map((cell,j)=><TableCell key={j} className="px-1 py-2 [overflow-wrap:anywhere]">{cell}</TableCell>)}
                </TableRow>)}</TableBody>
            </Table> : data?.kind==='BarChart' ? <ul aria-label={title} className="space-y-2 text-xs">
                {data.bars.map(bar=><li key={bar.label}>
                    <span className="block [overflow-wrap:anywhere]">{bar.label} · {bar.value}</span>
                    <meter className="block w-full" aria-hidden="true" min={0} max={data.maximum} value={Number(bar.value)}/>
                </li>)}
            </ul> : <div className={view.kind==='Metric'?'text-2xl font-semibold':''}>{view.value}</div>}
            {finished && canSave && db && (!live || owner===db.scope) && <details className="text-xs">
                <summary className="cursor-pointer">Save view on this device</summary>
                <p className="mt-2 text-muted-foreground">{live?'Checks the current count when you open it.':'Saves the displayed value as a snapshot.'}</p>
                <label className="my-2 grid gap-1">Title
                    <input className="rounded border bg-background px-2 py-1" maxLength={120} value={title}
                        onChange={e=>{setOverride(e.target.value);setMessage('')}}/>
                </label>
                {!live && <label className="my-2 grid gap-1">Subtitle (optional)
                    <input className="rounded border bg-background px-2 py-1" maxLength={120} value={subtitleDraft}
                        onChange={e=>{
                            setSubtitleDraft(e.target.value);
                            const next={...prefs};
                            if(e.target.value.trim())next.subtitle=e.target.value;
                            else delete next.subtitle;
                            applyPrefs(next);
                        }}/>
                </label>}
                <button className="underline" type="button" disabled={!title.trim()||saving||!!message} onClick={async()=>{
                    if(currentWorkspaceOffline()!==db)return;
                    setSaving(true);
                    try{
                        const cleanPrefs=!live?sanitizeViewPreferences({...prefs,...(subtitleDraft.trim()?{subtitle:subtitleDraft}:{})}):undefined;
                        await changeView(db,{title,create:live?{binding:'pages.total'}:{raw},...(cleanPrefs?{prefs:cleanPrefs}:{})});
                        setMessage('Saved in history.');
                    }catch(e){setMessage(e instanceof Error?e.message:'Could not save this view.')}
                    finally{setSaving(false)}
                }}>Save view</button>
                <p role="status">{message}</p>
            </details>}
        </CardContent>
    </Card>;
}
