import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { tenantsGetMyTenant, tenantsUpdateMyTenant } from '@/client';
import { projectsApi, type ProjectSummary, type ProjectMemberEntry } from '@/services/projectsApi';
import { useAuthStore } from '@/stores/auth';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { openProject, projectChoice } from '@/lib/cloudProject';
import { toast } from 'sonner';

type Profile = {tenant:{slug:string;name:string;settings:{locale?:string;timezone?:string}};can_manage:boolean};
type Resource = {id:string;name:string;kind?:string};
type Resources = {granted:Resource[];available:Resource[]};
type Members = {members:ProjectMemberEntry[];available:{user_id:string;email:string}[]};
const selectStyle='h-10 rounded-md border border-input bg-background px-3 text-sm max-w-full';

export function useWorkspaceProjects(enabled=true) {
    const user=useAuthStore(s=>s.user);
    return useQuery({queryKey:['cloud-projects',user?.tenant_slug,user?.id],queryFn:projectsApi.list,
        enabled:enabled && !!user,gcTime:0,retry:false});
}

export function WorkspaceProjects() {
    const user=useAuthStore(s=>s.user);
    const client=useQueryClient();
    const projects=useWorkspaceProjects();
    const info=useQuery({queryKey:['cloud-tenant',user?.tenant_slug,user?.id],gcTime:0,retry:false,
        queryFn:async()=> (await tenantsGetMyTenant({throwOnError:true})).data as unknown as Profile});
    const [selected,setSelected]=useState('');
    const items=projects.data?.projects ?? [];
    const current=items.find(p=>p.id===selected) ?? items.find(p=>p.id===projectChoice()) ?? items[0];
    const action=useMutation({
        mutationFn:(operation:()=>Promise<unknown>)=>operation(),
        onSuccess:async()=>{
            await Promise.all(['cloud-projects','cloud-tenant','cloud-access','my-plan'].map(key=>client.invalidateQueries({queryKey:[key]})));
            toast.success('Saved');
        },
        onError:(err:any)=>toast.error(err.response?.status===402 ? 'Your plan has reached its project limit.' :
            typeof err.response?.data?.detail==='string' ? err.response.data.detail : 'Could not save changes. Try again.'),
    });
    if (info.isError || projects.isError) return <p role="alert">Could not load this workspace. Refresh to try again.</p>;
    if (!info.data || projects.isLoading) return <p role="status">Loading workspace…</p>;
    const {tenant,can_manage}=info.data;
    const submit=(e:FormEvent<HTMLFormElement>)=>{
        e.preventDefault();
        const form=new FormData(e.currentTarget);
        const name=String(form.get('name')??'').trim();
        const timezone=String(form.get('timezone')??'').trim();
        if(name) action.mutate(()=>tenantsUpdateMyTenant({body:{name,settings:{...(timezone?{timezone}:{})}},throwOnError:true}));
    };
    return <div className="max-w-4xl space-y-5">
        <Card>
            <CardHeader><CardTitle>Workspace</CardTitle><CardDescription>{tenant.slug}</CardDescription></CardHeader>
            <CardContent>
                {can_manage ? <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
                    <label className="grow text-sm">Workspace name<Input name="name" defaultValue={tenant.name} required maxLength={120}/></label>
                    <label className="grow text-sm">Time zone<Input name="timezone" placeholder="Asia/Kuwait" defaultValue={tenant.settings.timezone}/></label>
                    <Button disabled={action.isPending}>Save workspace</Button>
                </form> : <p>{tenant.name}</p>}
            </CardContent>
        </Card>
        <Card>
            <CardHeader><CardTitle>Projects</CardTitle><CardDescription>The default project keeps the public site. Additional projects are drafts. Switching reloads the console in this tab.</CardDescription></CardHeader>
            <CardContent className="space-y-5">
                {can_manage && <form className="flex gap-2" onSubmit={e=>{
                    e.preventDefault();
                    const form=e.currentTarget;
                    const name=String(new FormData(form).get('project')??'').trim();
                    if (name) action.mutate(async()=>{const result=await projectsApi.create(name);setSelected(result.project.id);form.reset();});
                }}>
                    <Input aria-label="New project name" name="project" placeholder="New project name" maxLength={120} required/>
                    <Button disabled={action.isPending}>Create project</Button>
                </form>}
                {!current ? <p>No project access. Ask a workspace administrator to add you.</p> :
                <>
                    <div className="flex flex-wrap items-center gap-3">
                        <select className={selectStyle+' grow'} aria-label="Manage project" value={current.id} onChange={e=>setSelected(e.target.value)}>
                            {items.map(p=><option key={p.id} value={p.id}>{p.name}{p.is_default?' · Default':' · Draft'}</option>)}
                        </select>
                        {current.id===projectChoice()? <span className="text-sm text-muted-foreground">Open in this tab</span> :
                            <Button variant="outline" onClick={()=>openProject(current.id)}>Open project</Button>}
                    </div>
                    {!can_manage && !current.is_default && <SharedInventory key={current.id} id={current.id}/>}
                    {can_manage && <ProjectAccess key={current.id} project={current} busy={action.isPending}
                        save={op=>action.mutate(op)}/>}
                </>}
            </CardContent>
        </Card>
    </div>;
}

function SharedInventory({id}:{id:string}) {
    const inventory=useQuery({
        queryKey:['cloud-shared-edges',id],gcTime:0,retry:false,
        queryFn:()=>projectsApi.listEdgeResources(id),
    });
    if(inventory.isError) return <p role="alert">Could not load shared edge resources.</p>;
    if(!inventory.data?.granted.length) return null;
    return <section>
        <h4 className="text-sm font-medium">Shared edge inventory</h4>
        <ul className="text-sm text-muted-foreground">
            {inventory.data.granted.map(edge=><li key={edge.id}>{edge.name} · {edge.kind}</li>)}
        </ul>
    </section>;
}

function ProjectAccess({project,busy,save}:{project:ProjectSummary;busy:boolean;save:(fn:()=>Promise<unknown>)=>void}) {
    const id=project.id;
    const [role,setRole]=useState<'viewer'|'editor'>('viewer');
    const data=useQuery({queryKey:['cloud-access',id],gcTime:0,retry:false,queryFn:async()=>{
        const [members,sources,accounts,edges]=await Promise.all([
            projectsApi.listMembers(id),projectsApi.listProjectDatasources(id),projectsApi.listConnectedAccounts(id),
            project.is_default ? Promise.resolve({available:[],granted:[]}) : projectsApi.listEdgeResources(id)
        ]);
        return {members:members as Members,sources,accounts,edges};
    }});
    if(data.isError) return <p role="alert">Could not load project access.</p>;
    if(!data.data) return <p role="status">Loading access…</p>;
    const {members,sources,accounts,edges}=data.data;
    const resourceList=(title:string,resources:Resources,grant:(id:string,r:string)=>Promise<unknown>,revoke:(id:string,r:string)=>Promise<unknown>)=>
        <section className="space-y-2 border-t pt-4">
            <h4 className="font-medium">{title}</h4>
            {resources.granted.length+resources.available.length===0 && <p className="text-sm text-muted-foreground">None connected.</p>}
            {[...resources.granted,...resources.available].map(r=>{
                const assigned=resources.granted.includes(r);
                return <div key={r.id} className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm">{r.name}{r.kind && ' · '+r.kind}</span>
                    <Button variant="outline" size="sm" disabled={busy} onClick={()=>save(()=>(assigned?revoke:grant)(id,r.id))}>{assigned?'Revoke':'Assign'}</Button>
                </div>;
            })}
        </section>;
    return <>
        <form className="flex gap-2" onSubmit={e=>{
            e.preventDefault();
            const name=String(new FormData(e.currentTarget).get('name')??'').trim();
            if(name) save(()=>projectsApi.update(id,{name}));
        }}>
            <Input name="name" aria-label="Project name" defaultValue={project.name} required maxLength={120}/>
            <Button variant="outline" disabled={busy}>Rename</Button>
        </form>
        <section className="space-y-3 border-t pt-4">
            <h4 className="font-medium">Project members</h4>
            {members.members.map(m=><div key={m.user_id} className="flex items-center gap-2 text-sm">
                <span className="grow truncate">{m.email}</span><span>{m.role}</span>
                {!m.implicit && <Button variant="outline" size="sm" disabled={busy}
                    onClick={()=>save(()=>projectsApi.removeMember(id,m.user_id))}>Remove</Button>}
            </div>)}
            {!!members.available.length && <form className="flex flex-wrap gap-2" onSubmit={e=>{
                e.preventDefault();
                const member=String(new FormData(e.currentTarget).get('member'));
                save(()=>projectsApi.addMember(id,member,role));
            }}>
                <select className={selectStyle+' grow'} aria-label="Add workspace member" name="member">
                    {members.available.map(m=><option key={m.user_id} value={m.user_id}>{m.email}</option>)}
                </select>
                <select className={selectStyle} aria-label="Project role" value={role} onChange={e=>setRole(e.target.value as typeof role)}>
                    <option value="viewer">Viewer</option><option value="editor">Editor</option>
                </select>
                <Button disabled={busy}>Add member</Button>
            </form>}
        </section>
        <p className="text-sm text-muted-foreground">Resource assignments record project access. Provider credentials stay with workspace administrators.</p>
        {resourceList('Data sources',sources,projectsApi.grantDatasource,projectsApi.revokeDatasource)}
        {resourceList('Connected accounts',accounts,projectsApi.grantConnectedAccount,projectsApi.revokeConnectedAccount)}
        {!project.is_default && <>
            {resourceList('Shared edge inventory',edges,projectsApi.grantEdgeResource,projectsApi.revokeEdgeResource)}
            <p className="text-sm text-muted-foreground">Members can see assigned resource names and types. Credentials and operational access stay with the owning project.</p>
        </>}
        {!project.is_default && <div className="border-t pt-4">
            <Button variant="outline" disabled={busy} onClick={()=>{
                if (window.confirm('Archive this project? Members will lose access. Its drafts will be retained.')) {
                    save(async()=>{await projectsApi.delete(id);if(id===projectChoice()) openProject('default');});
                }
            }}>Archive project</Button>
        </div>}
    </>;
}

export function ProjectSwitcher() {
    const projects=useWorkspaceProjects();
    const choices=projects.data?.projects;
    const active=projectChoice();
    if(!choices || (!choices.length && active==='default') || (choices.length===1 && active==='default' && choices[0].is_default)) return null;
    const selected=choices.find(p=>p.id===active);
    return <select aria-label="Current project" className="h-9 max-w-48 truncate rounded-md border bg-background px-2 text-sm"
        value={selected?.id??''} onChange={e=>{if(e.target.value) openProject(e.target.value);}}>
        {!selected && <option value="" disabled>Choose a project</option>}
        {choices.map(p=><option key={p.id} value={p.id}>{p.name}{p.is_default||p.site_origin?'':' · Draft'}</option>)}
    </select>;
}
