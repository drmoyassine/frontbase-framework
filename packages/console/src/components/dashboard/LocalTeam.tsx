import React, {useEffect, useState} from 'react';
import {Copy, UserPlus} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from '@/components/ui/dialog';
import {ControlHint} from '@/components/ui/context-help';
import {useAuthStore} from '@/stores/auth';
import {BASE_PATH} from '@/lib/edition';

type Member = {id:string; email:string; role:string; managed:boolean};
type Method = 'link' | 'code' | 'email';
type Invitation = Omit<Member,'managed'> & {method:Method; expiresAt:string};
const providers={cloudflare:'Cloudflare',resend:'Resend',mailgun:'Mailgun',custom:'Custom HTTPS',none:'No provider'};
type Mail = {provider:keyof typeof providers; state:'ready'|'restricted'|'unconfigured'|'invalid'|'disabled'};
type Team = {members:Member[]; pending:Invitation[]; activationUrl?:string; mail?:Mail};
type Created = {expiresAt:string} & ({sent:true}|{sent:false;code:string;activation:string});

function activationPage(value?:string){
  const path=BASE_PATH+'/activate-team';
  // Older servers only support links on the current dashboard origin.
  if(value===undefined)return window.location.origin+path;
  try{
    const url=new URL(value);
    if((url.protocol==='https:'||url.origin===window.location.origin) &&
       !url.username&&!url.password&&url.href===url.origin+path)return url.href;
  }catch{/* A malformed configured address must not receive a secret. */}
  return '';
}

const mailStatus={
  ready:'Available', restricted:'Recipient restrictions', unconfigured:'Setup required',
  invalid:'Check configuration', disabled:'Team email off',
};
const mailHelp={
  ready:'Choose Email invitation to send a single-use link. Delivery depends on your mail provider.',
  restricted:'This host restricts email invitations. Share a private link or code instead.',
  unconfigured:'Set up a mail provider on the host to send invitations by email.',
  invalid:'Check the sender, provider settings and public address on the host.',
  disabled:'The host has not enabled email invitations. Private links and codes are available.',
};
function MailSetup({mail,activation}:{mail?:Mail;activation:string}){
  const state=mail?.state??'unconfigured';
  return <details className="rounded-xl border bg-card text-sm">
    <summary className="cursor-pointer rounded-xl p-4 focus-visible:ring-2 focus-visible:ring-ring">
      <span className="font-medium">Invitation settings</span>
      <span className="ms-2 text-muted-foreground">Email · {mailStatus[state]}</span>
    </summary>
    <div className="space-y-3 border-t p-4 text-muted-foreground [overflow-wrap:anywhere]">
      <p className="break-all"><strong className="text-foreground">Activation page</strong> · {activation||'Check the public address on the host.'}</p>
      <p>Set <code>FRONTBASE_TEAM_ORIGIN</code> on the host to use your own HTTPS domain. It overrides <code>FRONTBASE_PUBLIC_ORIGIN</code>.</p>
      <p><strong className="text-foreground">{providers[mail?.provider??'none']}</strong> · {mailHelp[state]}</p>
      <details>
        <summary className="cursor-pointer font-medium text-foreground">How to configure email on the host</summary>
        <p className="mt-2">Keep credentials in host secrets. Set <code>FRONTBASE_MAIL_PROVIDER</code> to one of the following values. Check account and form mail before switching providers.</p>
        <ul className="my-2 list-disc space-y-1 ps-5">
          <li><code>cloudflare</code> — Bind FRONTBASE_EMAIL and set FRONTBASE_MAIL_FROM. Only set FRONTBASE_MAIL_RECIPIENTS=any after confirming the binding can send to team recipients.</li>
          <li><code>resend</code> — Set RESEND_API_KEY and RESEND_FROM.</li>
          <li><code>mailgun</code> — Set MAILGUN_API_KEY, MAILGUN_DOMAIN, MAILGUN_REGION (us or eu) and FRONTBASE_MAIL_FROM.</li>
          <li><code>custom</code> — Set FRONTBASE_MAIL_API_URL (HTTPS), FRONTBASE_MAIL_API_TOKEN and FRONTBASE_MAIL_FROM.</li>
        </ul>
        <p>Verify the sender and HTTPS activation domain. Set <code>FRONTBASE_TEAM_EMAIL=1</code>, redeploy and reload this page. Verify receipt with a controlled address before inviting colleagues.</p>
      </details>
    </div>
  </details>;
}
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
  const [created,reveal]=useState<Created>();
  const editing=dialog && dialog!=='new'?dialog:undefined;
  const activation=activationPage(team?.activationUrl);
  const mail=team?.mail;
  const canEmail=mail?.state==='ready'&&!!activation;
  const canSubmit=role!==custom&&(editing?role!==editing.role:
    !!email.trim()&&!!activation&&(method!=='email'||canEmail));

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
    setMethod(canEmail?'email':'link');
    fail('');
    show(member??'new');
  }
  function close(){
    show(undefined);
    reveal(undefined);
    fail('');
  }
  async function change(path:string,body:object,delivery=method){
    if(busy)return;
    fail('');
    setBusy(true);
    try {
      const result=await request(path,body);
      if(path==='/invite'){
        const unavailable='The invitation could not be confirmed. Check pending invitations before retrying.';
        if(!Number.isFinite(Date.parse(result?.expiresAt)))throw Error(unavailable);
        if(delivery==='email'){
          if(result.sent!==true)throw Error(unavailable);
          reveal({sent:true,expiresAt:result.expiresAt});
        }else{
          const page=activationPage(result.activationUrl??team?.activationUrl);
          if(!page||typeof result.code!=='string'||!result.code)throw Error(unavailable);
          reveal({sent:false,code:result.code,expiresAt:result.expiresAt,activation:page});
        }
      } else close();
      refresh(n=>n+1);
    } catch(e){
      fail(e instanceof Error?e.message:'Could not save the change.');
      if(path==='/invite')refresh(n=>n+1);
    }
    finally{setBusy(false);}
  }
  function replace(item:Invitation,delivery:'email'|'link'){
    const prompt=delivery==='email'?'Email a new invitation to ':'Generate a new private link for ';
    if(!window.confirm(prompt+item.email+'? This replaces the previous invitation.'))return;
    setEmail(item.email);
    setRole(item.role);
    setMethod(delivery);
    void change('/invite',{email:item.email,role:item.role,method:delivery,replaceId:item.id},delivery);
  }
  const errorMessage=error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>;
  return <div className="space-y-4">
    {!dialog && errorMessage}
    {!team && (error?<Button variant="outline" onClick={()=>{fail('');refresh(n=>n+1);}}>Retry</Button>:<p role="status">Loading team…</p>)}
    {team && <>
      <section className="divide-y rounded-xl border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 p-4">
          <h4 className="font-semibold">Team members ({team.members.length})</h4>
          <ControlHint text="Choose a role and how to share a single-use invitation. Email is selected when delivery is enabled.">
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
            <p className="text-muted-foreground">{roleName(item.role)} · {item.method==='email'?'Email invitation':item.method==='link'?'Private link':'Activation code'} · Expires {new Date(item.expiresAt).toLocaleString()}</p>
          </div>
          <div className="flex flex-wrap gap-2">
          {canEmail&&<Button variant="outline" size="sm" disabled={busy} onClick={()=>replace(item,'email')}>
            {item.method==='email'?'Resend invitation':'Send by email'}</Button>}
          <Button variant="outline" size="sm" disabled={busy||!activation} onClick={()=>replace(item,'link')}>Regenerate private link</Button>
          <Button variant="outline" size="sm" disabled={busy} aria-label={'Revoke invitation for '+item.email}
            onClick={()=>{if(window.confirm('Revoke the invitation for '+item.email+'?'))void change('/revoke',{id:item.id});}}>Revoke</Button>
          </div>
        </div>)}
      </section>
      <MailSetup mail={team.mail} activation={activation}/>
    </>}
    <Dialog open={Boolean(dialog||created)} onOpenChange={value=>{if(!value&&!busy)close();}}>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg">
        <DialogHeader>
          <DialogTitle>{created?.sent?'Invitation accepted by provider':created?'Invitation ready':editing?'Manage access':'Add member'}</DialogTitle>
          <DialogDescription className="break-words">
            {created?.sent?'Delivery to '+email.trim()+' has not been confirmed.':
             created?'Share these details privately with '+email.trim()+'. No email was sent.':
             editing?editing.email:method==='email'?'Your colleague will receive a link to set their own password.':
             'Your colleague will set their own password. No email will be sent.'}
          </DialogDescription>
        </DialogHeader>
        {created ? <>
          {created.sent===true?null:method==='link'? <CopyField label="Private link" value={created.activation+'#'+encodeURIComponent(created.code)}/> : <>
            <CopyField label="Activation page" value={created.activation}/>
            <CopyField label="Activation code" value={created.code}/>
          </>}
          <p className="text-sm text-muted-foreground">Single use. Expires {new Date(created.expiresAt).toLocaleString()}.{!created.sent&&' Copy it now. You can regenerate it from Pending invitations.'}</p>
          <Button onClick={close}>Done</Button>
        </>:<form className="space-y-4" onSubmit={e=>{
          e.preventDefault();
          if(!canSubmit)return;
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
                <input name="method" type="radio" value={key} checked={method===key} onChange={()=>{setMethod(key);fail('');}}/>
                {key==='link'?'Private link':'Manual activation code'}
              </label>)}
              <label className={'flex items-center gap-2'+(canEmail?'':' text-muted-foreground')}>
                <input name="method" type="radio" value="email" checked={method==='email'} disabled={!canEmail}
                  onChange={()=>{setMethod('email');fail('');}} aria-describedby="team-email-help"/>
                Email invitation
              </label>
              <p className="text-xs text-muted-foreground" id="team-email-help">
                {canEmail?'Send a single-use link via '+providers[mail.provider]+'.':
                  mailHelp[team?.mail?.state??'unconfigured']}
              </p>
              {activation
                ? <p className="break-all text-xs text-muted-foreground">Activation page · {activation}</p>
                : <p role="alert" className="text-destructive">Check the activation address in Invitation settings.</p>}
            </fieldset>}
            {editing && <p className="text-sm text-muted-foreground">Changing access signs this member out of active sessions.</p>}
            <div className="flex flex-wrap justify-end gap-2">
              {editing && <Button variant="destructive" type="button" className="me-auto" onClick={()=>{
                if(window.confirm('Remove '+editing.email+' from the workspace and end their sessions?'))void change('/member',{id:editing.id,role:null});
              }}>Remove</Button>}
              <Button variant="outline" type="button" onClick={close}>Cancel</Button>
              <Button type="submit" disabled={!canSubmit}>
                {busy?'Saving…':editing?'Save changes':method==='email'?'Send invitation':method==='link'?'Create link':'Generate code'}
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
