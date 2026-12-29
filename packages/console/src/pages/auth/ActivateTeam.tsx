import React, {useLayoutEffect, useState} from 'react';
import {BASE_PATH} from '@/lib/edition';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';

function readFragment(){
  try{return decodeURIComponent(window.location.hash.slice(1));}
  catch{return '';}
}

export default function ActivateTeam(){
  const [code,setCode]=useState(readFragment);
  const [fromLink,setFromLink]=useState(Boolean(code));
  const [done,setDone]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState('');
  useLayoutEffect(()=>{
    // Keep the activation secret out of request URLs and history.
    if(window.location.hash)window.history.replaceState(window.history.state,'',window.location.pathname);
  },[]);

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
        <p className="text-sm text-muted-foreground">Use the email address your workspace owner invited. Set a password for your dashboard account.</p>
        <form className="space-y-4" onSubmit={activate}>
          <fieldset disabled={busy} className="space-y-4 text-sm">
            <label className="block">Email address
              <Input className="mt-1" required type="email" name="email" autoComplete="username"/>
            </label>
            {fromLink?<div className="flex flex-wrap items-center justify-between gap-2">
              <span>Private invitation loaded</span>
              <Button type="button" variant="link" size="sm" onClick={()=>{setCode('');setFromLink(false);}}>Use a code</Button>
            </div>:<label className="block">Activation code
              <Input className="mt-1" required type="password" autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)}/>
            </label>}
            <label className="block">New password
              <Input className="mt-1" type="password" name="password" autoComplete="new-password" required minLength={12} maxLength={128} aria-describedby="password-help"/>
            </label>
            <p id="password-help" className="text-xs text-muted-foreground">Use 12–128 characters.</p>
            <label className="block">Confirm password
              <Input className="mt-1" type="password" name="confirm" autoComplete="new-password" required minLength={12} maxLength={128}/>
            </label>
            {error && <p role="alert" className="break-words text-destructive">{error}</p>}
            <Button type="submit" className="w-full">{busy?'Activating…':'Activate account'}</Button>
          </fieldset>
        </form>
      </>}
      <Button asChild className="w-full" variant={done?'default':'outline'}>
        <a href={BASE_PATH+'/login'}>Sign in</a>
      </Button>
    </section>
  </main>;
}
