import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { isCloud } from '@/lib/edition';
import { useAuthStore } from '@/stores/auth';
import { useBuilderStore } from '@/stores/builder';
import { toast } from 'sonner';

export function usePlatformSite() {
  const user = useAuthStore(s => s.user);
  return isCloud() && window.location.hostname === 'app.frontbase.dev' &&
    user?.tenant_slug === '_root' && (user.is_master === true || user.role === 'owner');
}
type Status = {
  revision:number; legacy:boolean; worker:string; version?:string; pageId:string|null;
  history:{id:number;created:string;operation:string}[];
};
async function site<T>(action:string,body?:object): Promise<T> {
  const response = await fetch('/api/platform-site/'+action, {
    cache:'no-store', method:body?'POST':'GET',
    ...(body ? {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {}),
  });
  const data=await response.json().catch(()=>null);
  if(!response.ok || !data) throw Error(data?.error || 'Could not reach the site Worker.');
  return data;
}

export function SitePublication({id,close}:{id:string;close:()=>void}) {
  const [preview,setPreview]=useState<{html:string;updatedAt:string;revision:number}>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let current=true;
    site<Status>('status').then(async ({revision})=>{
      const data=await site<{html:string;updatedAt:string}>('preview',{id,revision});
      if(current)setPreview({...data,revision});
    }).catch(e=>{if(current)setError(e.message);});
    return ()=>{current=false;};
  },[id]);
  async function publish(){
    if(!preview)return;
    setBusy(true);
    try {
      await site('publish',{id,revision:preview.revision,updatedAt:preview.updatedAt});
      toast.success('Published to frontbase.dev');
      close();
    }catch(e){setError((e as Error).message);} finally {setBusy(false);}
  }
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)close();}}>
    <DialogContent className="max-w-5xl">
      <DialogTitle>Review frontbase.dev</DialogTitle>
      <DialogDescription>Only the saved page copy goes live. You can restore the previous version from Infrastructure.</DialogDescription>
      {error && <p role="alert">{error}</p>}
      {preview && <iframe title="Homepage preview" className="w-full h-[60vh] rounded border" sandbox="" srcDoc={preview.html}/>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={close}>Cancel</Button>
        <Button disabled={!preview||!!error||busy} onClick={publish}>Publish to frontbase.dev</Button>
      </div>
    </DialogContent>
  </Dialog>;
}

export function PlatformSite(){
  const enabled=usePlatformSite();
  return enabled ? <SitePanel/> : null;
}
function SitePanel(){
  const navigate=useNavigate();
  const [item,setItem]=useState<Status>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [preview,setPreview]=useState(false);
  async function refresh(){
    setError('');setBusy(true);
    try {setItem(await site<Status>('status'));}
    catch(e){setItem(undefined);setError((e as Error).message);}
    finally{setBusy(false);}
  }
  useEffect(()=>{void refresh();},[]);
  async function change(action:'open'|'legacy'|'restore',id?:number) {
    if(!item||busy)return;
    if(action!=='open'&&!window.confirm('Switch the live homepage on frontbase.dev to '+(action==='legacy'?'the previous site':'revision '+id)+'?'))return;
    setBusy(true);
    try{
      const result=await site<{id?:string}>(action,{revision:item.revision,id});
      if(action==='open'&&result.id){
        await useBuilderStore.getState().loadPagesFromDatabase(false,true);
        const store=useBuilderStore.getState();
        if(!store.pages.some(p=>p.id===result.id))throw Error('Refresh the page list to open this draft.');
        store.setCurrentPageId(result.id);
        navigate('/builder/'+encodeURIComponent(result.id));
      }
      else await refresh();
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <section className="border rounded-lg p-4 space-y-3 mb-4">
    <div className="flex gap-3 items-center flex-wrap">
      <a className="font-semibold underline" href="https://frontbase.dev/" target="_blank" rel="noreferrer">frontbase.dev</a>
      <span className="text-muted-foreground text-xs">Platform website · Root workspace</span>
      <Button className="ml-auto" size="sm" variant="outline" disabled={busy} onClick={refresh}>Refresh status</Button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {item&&<>
      <p className="text-sm">{item.worker} · Worker {item.version?.slice(0,8)} · {item.legacy?'Previous site':'Homepage revision '+item.revision}</p>
      <p className="text-xs text-muted-foreground">Edit the title and introduction first, then the headings and paragraphs below the demo. Save and review before publishing.</p>
      <div className="flex gap-2 flex-wrap">
        <Button size="sm" disabled={busy} onClick={()=>change('open')}>{item.pageId?'Edit in Builder':'Create private Builder draft'}</Button>
        {item.pageId&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>setPreview(true)}>Review and publish</Button>}
        {!item.legacy&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>change('legacy')}>Switch to previous site</Button>}
      </div>
      {preview&&item.pageId&&<SitePublication id={item.pageId} close={()=>{setPreview(false);void refresh();}}/>}
      <details><summary className="text-sm cursor-pointer">Release history</summary>
        {[...item.history,{id:0,operation:'Original release',created:''}].map(row=><div key={row.id} className="flex items-center gap-3 py-2 text-xs">
          <span>#{row.id} · {row.operation} {row.created && new Date(row.created).toLocaleString()}</span>
          {row.id===item.revision?'Live':<Button size="sm" variant="outline" disabled={busy} onClick={()=>change('restore',row.id)}>Restore</Button>}
        </div>)}
      </details>
    </>}
  </section>;
}
