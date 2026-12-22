import { createStreamingParser } from '@openuidev/lang-core';
import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { currentWorkspaceOffline, workspaceChange } from '../../../../frontagent/src/offline/client';

const shape = { type:'object', properties:{title:{type:'string'},value:{type:'string'}}, required:['title','value'] };
const schema = {properties:{Card:{},Metric:{}},$defs:{Card:shape,Metric:shape}};

// A single bounded statement with two JSON strings. No state declarations,
// model-supplied actions, arbitrary component names, expressions, HTML or URLs.
export function parseWorkspaceView(raw:string, finished:boolean) {
    const text=raw.trim();
    if (text.length>4096 || !/^root\s*=\s*(Card|Metric)\s*\(\s*"/.test(text)) return;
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
        }catch{return;}
    }
    try {
        const parsed=createStreamingParser(schema).set(text,finished);
        const root=parsed.root;
        if(!root || (root.typeName!=='Card' && root.typeName!=='Metric') || root.hasDynamicProps ||
            parsed.meta.errors.length || parsed.meta.statementCount!==1 || (finished && parsed.meta.incomplete))return;
        const {title,value}=root.props;
        if(typeof title!=='string' || !title.trim() || title.length>120 || typeof value!=='string' || value.length>2048)return;
        return {title,value,kind:root.typeName};
    } catch { return; }
}

export default function WorkspaceView({raw,finished,initialTitle,pageMetric=false,canSave=true}:{
    raw:string;finished:boolean;initialTitle?:string;pageMetric?:boolean;canSave?:boolean
}){
    const view=parseWorkspaceView(raw,finished);
    const [override,setOverride]=useState(initialTitle);
    const [message,setMessage]=useState('');
    const [saving,setSaving]=useState(false);
    if(!view)return <>{raw}</>;
    const title=override ?? view.title;
    const live=pageMetric && view.kind==='Metric' && view.title==='Accessible pages' && /^\d+$/.test(view.value);
    const db=currentWorkspaceOffline();
    return <Card className="min-w-0 shadow-none">
        <CardHeader className="p-3"><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
        <CardContent className="space-y-2 p-3 pt-0">
            <div className={view.kind==='Metric'?'text-2xl font-semibold':''}>{view.value}</div>
            {finished && canSave && db && <details className="text-xs">
                <summary className="cursor-pointer">Save view on this device</summary>
                <p className="mt-2 text-muted-foreground">{live?'Checks the current count when you open it.':'Saves the displayed value as a snapshot.'}</p>
                <label className="my-2 grid gap-1">Title
                    <input className="rounded border bg-background px-2 py-1" maxLength={120} value={title}
                        onChange={e=>{setOverride(e.target.value);setMessage('')}}/>
                </label>
                <button className="underline" type="button" disabled={!title.trim()||saving||!!message} onClick={async()=>{
                    if(currentWorkspaceOffline()!==db)return;
                    setSaving(true);
                    try{
                        const name=title.trim();
                        const rows=await db.listLocal<{title:string}>('agent-view:');
                        if(currentWorkspaceOffline()!==db)return;
                        if(rows.some(r=>typeof r.value?.title==='string' && r.value.title.trim().toLowerCase()===name.toLowerCase())){
                            setMessage('Choose a different title. A saved view already uses this name.');
                            return;
                        }
                        await db.putLocal('agent-view:'+crypto.randomUUID(),live?
                            {binding:'pages.total',title:name}:{raw,title:name});
                        setMessage('Saved in history.');
                        window.dispatchEvent(new Event(workspaceChange));
                    }catch{setMessage('Could not save this view.')}
                    finally{setSaving(false)}
                }}>Save view</button>
                <p role="status">{message}</p>
            </details>}
        </CardContent>
    </Card>;
}
