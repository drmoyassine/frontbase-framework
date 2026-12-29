import React, {useEffect, useState} from 'react';
import {Copy, UserPlus} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from '@/components/ui/dialog';
import {ControlHint} from '@/components/ui/context-help';
import {useAuthStore} from '@/stores/auth';
import {BASE_PATH} from '@/lib/edition';

type Member = {id:string; email:string; role:string; managed:boolean};
type Method = 'link' | 'code';
type Invitation = Omit<Member,'managed'> & {method:Method; expiresAt:string};
type Team = {members:Member[]; pending:Invitation[]};
const roles = [
  ['team_viewer','Viewer','View the page directory.'],
  ['team_analyst','Analyst','Read aggregate traffic reports.'],
  ['team_contributor','Contributor','View pages and edit drafts.'],
  ['team_editor','Editor','Edit drafts and publish content.'],
  ['admin','Administrator','Manage the workspace and its settings. Reserve this role for trusted administrators.'],
  ['custom','Custom','Choose exactly which tasks this member can perform.'],
];
const grants = [['r','View pages'],['w','Edit drafts'],['p','Publish content'],['a','Read analytics']];
const custom = 'team_custom_';
const roleName = (value:string) => value.startsWith(custom)
  ? 'Custom · '+grants.filter(([key])=>value.slice(custom.length).includes(key)).map(([,label])=>label).join(', ')
  : roles.find(([id])=>id===value)?.[1] ?? (['owner','master_admin','master'].includes(value) ? 'Owner' : value);

function RoleField({role,set}:{role:string;set:(role:string)=>void}) {
  const value=role.startsWith(custom)?'custom':role;
  const active=role.slice(custom.length);
  const toggle=(key:string,enabled:boolean)=>{
    const next=new Set(active);
    if(key==='a')enabled?next.add(key):next.delete(key);
    else {
      // Publishing requires editing, which in turn requires page visibility.
      const chain='rwp';
      for(const bit of enabled?chain.slice(0,chain.indexOf(key)+1):chain.slice(chain.indexOf(key))) {
        enabled?next.add(bit):next.delete(bit);
      }
    }
    set(custom+grants.filter(([bit])=>next.has(bit)).map(([bit])=>bit).join(''));
  };
  return <div className="space-y-2">
    <label className="block text-sm font-medium" htmlFor="team-role">Role</label>
    <select className="h-10 w-full rounded-md border bg-background px-3 text-sm" id="team-role"
        value={value} onChange={e=>set(e.target.value==='custom'?custom+'r':e.target.value)}>
      {roles.map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select>
    <p className="text-sm text-muted-foreground">{roles.find(([id])=>id===value)?.[2]}</p>
    {value==='custom' && <fieldset className="grid gap-2 rounded-md border p-3 text-sm">
      <legend className="px-1">Permissions</legend>
      {grants.map(([bit,title])=><label key={bit} className="flex items-center gap-2">
        <input type="checkbox" checked={active.includes(bit)} onChange={e=>toggle(bit,e.target.checked)}/>{title}
      </label>)}
      <p className="text-xs text-muted-foreground">Publishing includes draft editing and page access.</p>
      {!active && <p role="alert">Choose at least one permission.</p>}
    </fieldset>}
  </div>;
}

async function request(path='',body?:object,signal?:AbortSignal){
  const response=await fetch('/api/team'+path,{
    credentials:'same-origin', cache:'no-store', redirect:'error', signal,
    ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),
  });
  const result=await response.json().catch(()=>null);
  if(!response.ok)throw Error(typeof result?.detail==='string'?result.detail:'Could not complete this team request.');
  return result;
}

function CopyField({label,value}:{label:string;value:string}){
  const [message,set]=useState('');
  return <div className="space-y-1">
    <label className="text-sm font-medium" htmlFor={'copy-'+label.replace(/ /g,'-')}>{label}</label>
    <div className="flex gap-2">
      <Input id={'copy-'+label.replace(/ /g,'-')} readOnly value={value} className="min-w-0 font-mono"
        onFocus={e=>e.currentTarget.select()}/>
      <Button type="button" variant="outline" aria-label={'Copy '+label.toLowerCase()} onClick={async()=>{
        try {await navigator.clipboard.writeText(value);set('Copied.');}
        catch {set('Select the field and copy it manually.');}
      }}><Copy aria-hidden/>Copy</Button>
    </div>
    <p className="text-xs text-muted-foreground" role="status">{message}</p>
  </div>;
}

function TeamManager(){
  const [team,setTeam]=useState<Team>();
  const [revision,refresh]=useState(0);
  const [error,fail]=useState('');
  const [busy,setBusy]=useState(false);
  const [dialog,show]=useState<Member|'new'>();
  const [email,setEmail]=useState('');
  const [role,setRole]=useState('team_viewer');
  const [method,setMethod]=useState<Method>('link');
  const [created,reveal]=useState<{code:string;expiresAt:string}>();
  const editing=dialog && dialog!=='new'?dialog:undefined;
  const activation=window.location.origin+BASE_PATH+'/activate-team';

  useEffect(()=>{
    const controller=new AbortController();
    request('',undefined,controller.signal).then(result=>{
      if(!Array.isArray(result?.members)||!Array.isArray(result?.pending))throw Error('Could not read the team directory.');
      if(!controller.signal.aborted)setTeam(result);
    }).catch(e=>{if(!controller.signal.aborted){setTeam(undefined);fail(e.message);}});
    return ()=>controller.abort();
  },[revision]);
  function open(member?:Member){
    setRole(member?.role??'team_viewer');
    setEmail(member?.email??'');
    setMethod('link');
    fail('');
    show(member??'new');
  }
  function close(){
    show(undefined);
    reveal(undefined);
    fail('');
  }
  async function change(path:string,body:object){
    if(busy)return;
    fail('');
    setBusy(true);
    try {
      const result=await request(path,body);
      if(path==='/invite'){
        if(!result?.code)throw Error('The activation details were unavailable. Refresh the list and revoke the pending invitation before retrying.');
        reveal(result);
      } else close();
      refresh(n=>n+1);
    } catch(e){fail(e instanceof Error?e.message:'Could not save the change.');}
    finally{setBusy(false);}
  }
  const errorMessage=error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>;
  return <div className="space-y-4">
    {!dialog && errorMessage}
    {!team && (error?<Button variant="outline" onClick={()=>{fail('');refresh(n=>n+1);}}>Retry</Button>:<p role="status">Loading team…</p>)}
    {team && <>
      <section className="divide-y rounded-xl border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 p-4">
          <h4 className="font-semibold">Team members ({team.members.length})</h4>
          <ControlHint text="Create a private invitation link or an activation code. No email is sent.">
            <Button disabled={busy} onClick={()=>open()}><UserPlus aria-hidden/>Add member</Button>
          </ControlHint>
        </div>
        {team.members.map(member=><div key={member.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0 text-sm">
            <p className="break-all font-medium">{member.email}</p>
            <p className="text-muted-foreground">{roleName(member.role)}</p>
          </div>
          {member.managed && <Button variant="outline" size="sm" disabled={busy}
            aria-label={'Manage '+member.email} onClick={()=>open(member)}>Manage</Button>}
        </div>)}
      </section>
      <section className="divide-y rounded-xl border bg-card">
        <h4 className="p-4 font-semibold">Pending invitations ({team.pending.length})</h4>
        {!team.pending.length && <p className="p-4 text-sm text-muted-foreground">No invitations are waiting for activation.</p>}
        {team.pending.map(item=><div key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0 text-sm">
            <p className="break-all font-medium">{item.email}</p>
            <p className="text-muted-foreground">{roleName(item.role)} · {item.method==='link'?'Private link':'Activation code'} · Expires {new Date(item.expiresAt).toLocaleString()}</p>
          </div>
          <Button variant="outline" size="sm" disabled={busy} aria-label={'Revoke invitation for '+item.email}
            onClick={()=>{if(window.confirm('Revoke the invitation for '+item.email+'?'))void change('/revoke',{id:item.id});}}>Revoke</Button>
        </div>)}
      </section>
    </>}
    <Dialog open={Boolean(dialog)} onOpenChange={value=>{if(!value&&!busy)close();}}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg">
        <DialogHeader>
          <DialogTitle>{created?'Invitation ready':editing?'Manage access':'Add member'}</DialogTitle>
          <DialogDescription className="break-words">
            {created?'Share these details privately with '+email+'. No email was sent.':editing?editing.email:'Your colleague will set their own password. No email will be sent.'}
          </DialogDescription>
        </DialogHeader>
        {created ? <>
          {method==='link'? <CopyField label="Private link" value={activation+'#'+encodeURIComponent(created.code)}/> : <>
            <CopyField label="Activation page" value={activation}/>
            <CopyField label="Activation code" value={created.code}/>
          </>}
          <p className="text-sm text-muted-foreground">Single use. Expires {new Date(created.expiresAt).toLocaleString()}. Copy it now. Once closed, you can only revoke and replace it.</p>
          <Button onClick={close}>Done</Button>
        </>:<form className="space-y-4" onSubmit={e=>{
          e.preventDefault();
          if(role===custom)return;
          if(editing)void change('/member',{id:editing.id,role});
          else void change('/invite',{email:email.trim(),role,method});
        }}>
          <fieldset disabled={busy} className="min-w-0 space-y-4">
            {!editing && <label className="block text-sm font-medium">Email address
              <Input className="mt-2" type="email" required autoComplete="off" value={email} onChange={e=>setEmail(e.target.value)}/>
            </label>}
            <RoleField role={role} set={setRole}/>
            {!editing && <fieldset className="space-y-2 text-sm">
              <legend className="mb-1 font-medium">Activation method</legend>
              {(['link','code'] as const).map(key=><label key={key} className="flex items-center gap-2">
                <input name="method" type="radio" value={key} checked={method===key} onChange={()=>setMethod(key)}/>
                {key==='link'?'Private link':'Manual activation code'}
              </label>)}
            </fieldset>}
            {editing && <p className="text-sm text-muted-foreground">Changing access signs this member out of active sessions.</p>}
            <div className="flex flex-wrap justify-end gap-2">
              {editing && <Button variant="destructive" type="button" className="me-auto" onClick={()=>{
                if(window.confirm('Remove '+editing.email+' from the workspace and end their sessions?'))void change('/member',{id:editing.id,role:null});
              }}>Remove</Button>}
              <Button variant="outline" type="button" onClick={close}>Cancel</Button>
              <Button type="submit" disabled={role===custom||(editing?role===editing.role:!email.trim())}>
                {busy?'Saving…':editing?'Save changes':method==='link'?'Create link':'Generate code'}
              </Button>
            </div>
          </fieldset>
        </form>}
        {errorMessage}
      </DialogContent>
    </Dialog>
  </div>;
}

// Keep invitation material out of persisted queries and discard it when the owner changes.
export function LocalTeam(){
  const user=useAuthStore(s=>s.user);
  if(!user||!['owner','master','master_admin'].includes(user.role??''))return <p className="text-sm text-muted-foreground">Only the workspace owner can manage team access.</p>;
  return <TeamManager key={JSON.stringify([user.tenant_slug,user.id,user.role])}/>;
}
