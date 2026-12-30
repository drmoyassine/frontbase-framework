import React, {useLayoutEffect, useState} from 'react';
import {BASE_PATH} from '@/lib/edition';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';

const recoveryKey='frontbase:team:reload';
function readFragment(){
  try{return decodeURIComponent(window.location.hash.slice(1));}catch{return '';}
}

// Separate the temporary tab key from the encrypted history entry. Neither
// contains a usable link by itself. A bare navigation never restores a link.
async function prepareRecovery(code:string){
  const key=crypto.getRandomValues(new Uint8Array(32));
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const aes=await crypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt']);
  const body=await crypto.subtle.encrypt({name:'AES-GCM',iv},aes,new TextEncoder().encode(code));
  return {key:Array.from(key),entry:{iv:Array.from(iv),body:Array.from(new Uint8Array(body))}};
}

async function restoreRecovery(){
  const item=window.history.state?.teamReload;
  if(!item || (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming)?.type!=='reload')return '';
  const saved=JSON.parse(sessionStorage.getItem(recoveryKey)||'null');
  if(!saved||saved.until<=Date.now())return '';
  const aes=await crypto.subtle.importKey('raw',new Uint8Array(saved.key),'AES-GCM',false,['decrypt']);
  return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(item.iv)},aes,new Uint8Array(item.body)));
}

export default function ActivateTeam(){
  const [code,setCode]=useState<string>(readFragment);
  const [fromLink,setFromLink]=useState(Boolean(code));
  const [manual,setManual]=useState(false);
  const [address,setAddress]=useState('');
  const [done,setDone]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState('');
  useLayoutEffect(()=>{
    let closed=false;
    if(!code)void restoreRecovery().then(token=>{
      if(!closed&&token){setCode(token);setFromLink(true);setManual(false);}
    }).catch(()=>{}).finally(()=>{
      if(!closed)try{sessionStorage.removeItem(recoveryKey);}catch{}
    });
    function onLink(){if(window.location.hash)window.location.reload();}
    window.addEventListener('hashchange',onLink);
    return ()=>{closed=true;window.removeEventListener('hashchange',onLink);};
  },[]);
  useLayoutEffect(()=>{
    if(window.location.hash)window.history.replaceState(window.history.state,'',window.location.pathname);
    if(!fromLink||!code)return;
    try{sessionStorage.removeItem(recoveryKey);}catch{}
    const abort=new AbortController();
    let expiry=Date.now()+300000;
    let timer:number|undefined;
    let recovery:Awaited<ReturnType<typeof prepareRecovery>>|undefined;
    void prepareRecovery(code).then(value=>{
      if(abort.signal.aborted)return;
      window.history.replaceState({...window.history.state,teamReload:value.entry},'',window.location.pathname);
      recovery=value;
    }).catch(()=>{});
    function save(){
      if(!recovery||expiry<=Date.now())return;
      try{
        sessionStorage.setItem(recoveryKey,JSON.stringify({key:recovery.key,until:Math.min(expiry,Date.now()+300000)}));
      }catch{/* Blocked storage leaves the original link usable. */}
    }
    function reject(reason:string){
      setCode('');setFromLink(false);setAddress('');fail(reason);
    }
    window.addEventListener('pagehide',save);
    void (async()=>{
      try{
        const r=await fetch('/api/team/invitation',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
          headers:{'Content-Type':'application/json'},body:JSON.stringify({code}),signal:abort.signal});
        if(abort.signal.aborted)return;
        if(r.status===410)return reject('This invitation has expired. Ask the workspace owner for a new link.');
        if(r.status===400)return reject('This link is invalid, replaced or already used. Ask the workspace owner for a new invitation.');
        if(!r.ok)throw Error();
        const details=await r.json();
        if(abort.signal.aborted)return;
        expiry=Date.parse(details.expiresAt);
        if(!Number.isFinite(expiry)||!details.email)throw Error();
        setAddress(details.email);
        timer=window.setTimeout(()=>reject('This invitation has expired. Ask for a new link.'),Math.max(0,expiry-Date.now()));
      }catch{
        if(!abort.signal.aborted)fail('Could not check this invitation. Refresh to retry or reopen the original link.');
      }
    })();
    return ()=>{
      abort.abort();window.removeEventListener('pagehide',save);window.clearTimeout(timer);
      if(window.history.state?.teamReload){
        const state={...window.history.state};delete state.teamReload;
        window.history.replaceState(state,'',window.location.pathname);
      }
    };
  },[code,fromLink]);

  async function activate(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const form=event.currentTarget;
    const fields=new FormData(form);
    const email=String(fields.get('email')).trim();
    const password=String(fields.get('password'));
    if(password!==fields.get('confirm')){fail('Passwords must match.');return;}
    if(!code.trim()){fail('Enter your activation code.');return;}
    setBusy(true);
    fail('');
    try{
      const response=await fetch('/api/team/activate',{
        method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({email,code:code.trim(),password}),
      });
      if(!response.ok){
        const result=await response.json().catch(()=>null);
        fail(typeof result?.detail==='string'?result.detail:'Check your email and invitation or ask the owner for a new one.');
        return;
      }
      form.reset();
      setCode('');
      setDone(true);
    }catch{fail('Could not confirm activation. Check your connection or try signing in.');}
    finally{setBusy(false);}
  }

  return <main className="flex min-h-screen items-center justify-center bg-background p-4">
    <section className="w-full max-w-md space-y-5 rounded-xl border bg-card p-6 shadow-sm">
      <h1 className="text-xl font-semibold">{done?'Account activated':'Join your workspace'}</h1>
      {done?<p role="status">Sign in with your email and new password to open the dashboard.</p>:<>
        {!fromLink&&!manual&&!error&&<p className="text-sm text-muted-foreground">Open the complete private link from your invitation. If you no longer have it, ask the workspace owner for a new one.</p>}
        {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
        {fromLink&&!address&&!error&&<p role="status">Checking your invitation…</p>}
        {!manual&&<Button type="button" variant="link" onClick={()=>{setCode('');setFromLink(false);setAddress('');fail('');setManual(true);}}>Have an activation code?</Button>}
        {(address||manual)&&<form className="space-y-4" onSubmit={activate}>
          <fieldset disabled={busy} className="space-y-4 text-sm">
            {fromLink&&<p role="status">Private invitation loaded</p>}
            <label className="block">Email address
              <Input className="mt-1" required type="email" name="email" readOnly={fromLink} defaultValue={address} autoComplete="username"/>
            </label>
            {manual&&<label className="block">Activation code
              <Input className="mt-1" required type="password" autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)}/>
            </label>}
            <label className="block">New password
              <Input className="mt-1" type="password" name="password" autoComplete="new-password" required minLength={12} maxLength={128} aria-describedby="password-help"/>
            </label>
            <p id="password-help" className="text-xs text-muted-foreground">Use 12–128 characters.</p>
            <label className="block">Confirm password
              <Input className="mt-1" type="password" name="confirm" autoComplete="new-password" required minLength={12} maxLength={128}/>
            </label>

            <Button type="submit" className="w-full">{busy?'Activating…':'Activate account'}</Button>
          </fieldset>
        </form>}
      </>}
      <Button asChild className="w-full" variant={done?'default':'outline'}>
        <a href={BASE_PATH+'/login'}>Sign in</a>
      </Button>
    </section>
  </main>;
}
