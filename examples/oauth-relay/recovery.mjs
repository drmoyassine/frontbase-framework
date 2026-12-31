// Only the fixed recovery return point of the hosted relay. OAuth callback
// URLs, including ones containing a query, are always left to the relay.
const origin='https://oauth.frontbase.dev';
const fixed='https://app.frontbase.dev/api/auth/reset-password';
const baseHeaders={'cache-control':'private, no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-frame-options':'DENY'};

function landing() {
  const nonce=crypto.randomUUID();
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Reset password · Frontbase</title><style nonce="${nonce}">
  *{box-sizing:border-box}body{color:#171831;background:#f6f6fb;font:16px/1.5 system-ui,sans-serif;margin:0}
  main{max-inline-size:440px;margin:10vh auto;background:white;border-radius:16px;padding:32px;border:1px solid #e5e6eb}
  h1{letter-spacing:-1px;line-height:1.2}a,strong{color:#4f3be4}input,button{font:inherit;display:block;inline-size:100%;margin-block:7px 16px;padding:10px 14px;border:1px solid #cdd0db;border-radius:8px}
  button{background:#513fe5;color:white;cursor:pointer}button:disabled{opacity:.6}
  </style></head><body><main><strong>Frontbase</strong><h1>Reset password</h1>
  <p role="status">Open the most recent password reset link sent to your email address.</p>
  <form hidden method="post"><input type="hidden" autocomplete="username" id="identity"><label>New password<input id="pw" required type="password" minlength="12" maxlength="128" autocomplete="new-password"></label>
  <label>Confirm password<input id="again" required type="password" minlength="12" maxlength="128" autocomplete="new-password"></label>
  <button>Change password</button></form>
  <a href="https://app.frontbase.dev/admin/forgot-password">Request another link</a></main>
  <script nonce="${nonce}">
  (()=>{
  const params=new URLSearchParams(location.hash.slice(1));
  history.replaceState(null,'','/');
  const form=document.querySelector('form'),status=document.querySelector('[role=status]'),btn=form.querySelector('button');
  let token=params.get('access_token');
  if(params.get('type')!=='recovery'||!token||token.length>8192)return;
  let email;
  try {
    const data=JSON.parse(atob(token.split('.')[1].replaceAll('-','+').replaceAll('_','/')));
    if(typeof data.email!=='string'||!data.email.includes('@')||!Number.isFinite(data.exp)||data.exp*1000<=Date.now())return;
    email=data.email;
  } catch{return}
  // The provider verifies the token. The decoded address is only a display hint.
  document.querySelector('#identity').value=email;
  form.hidden=false;
  status.textContent='Choose at least 12 characters for '+email+'.';
  form.onsubmit=async e=>{
    e.preventDefault();
    if(!token||btn.disabled)return;
    const password=document.querySelector('#pw').value;
    if(password!==document.querySelector('#again').value){status.textContent='Passwords must match.';return}
    btn.disabled=true;
    try{
      const res=await fetch('/frontbase-recovery',{method:'POST',credentials:'omit',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,token})});
      if(!res.ok)throw Error();
      token='';form.reset();form.hidden=true;
      status.textContent='Password updated. Sign in with your new password.';
      const link=document.querySelector('a');link.href='https://app.frontbase.dev/admin/login';link.textContent='Sign in';
    }catch{status.textContent='Could not update the password. Try another password or request a new link.';btn.disabled=false}
  };
  })();
  </script></body></html>`;
  return new Response(html,{headers:{...baseHeaders,'content-type':'text/html; charset=utf-8',
    'content-security-policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; connect-src 'self'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'"}});
}

export async function recovery(req,env,relay) {
  const url=new URL(req.url);
  if(url.origin!==origin || url.search)return relay();
  if(req.method==='GET'&&url.pathname==='/'&&req.headers.get('accept')?.includes('text/html'))return landing();
  if(url.pathname!=='/frontbase-recovery')return relay();
  const fail=(status=400)=>new Response(null,{status,headers:baseHeaders});
  if(req.method!=='POST'||req.headers.get('origin')!==origin||
    req.headers.get('content-type')!=='application/json'||Number(req.headers.get('content-length')??0)>12000)return fail(403);
  try{
    const reader=req.body?.getReader();
    if(!reader)return fail();
    let size=0,raw='';
    const decoder=new TextDecoder();
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>12000){await reader.cancel();return fail(413)}
      raw+=decoder.decode(value,{stream:true});
    }
    const {email,password,token}=JSON.parse(raw+decoder.decode());
    if(typeof password!=='string'||password.length<12||password.length>128||
      typeof email!=='string'||email.length>254||typeof token!=='string'||token.length>8192||
      !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return fail();
    const res=await env.CLOUD.fetch(new Request(fixed,{method:'POST',redirect:'manual',
      headers:{'content-type':'application/json'},body:JSON.stringify({email,password,token})}));
    if(res.ok&&(await res.json()).success===true)return new Response(null,{status:204,headers:baseHeaders});
    return fail();
  }catch{return fail(503)}
}
