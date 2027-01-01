import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {createHmac,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const host=fileURLToPath(new URL('../',import.meta.url));
const {chromium}=createRequire(join(host,'package.json'))('@playwright/test');
const s=createServer().listen(0,'127.0.0.1');
await once(s,'listening');const port=s.address().port;await new Promise(r=>s.close(r));
const email='test@example.test',password=randomUUID()+'aA1!',origin='http://127.0.0.1:'+port;
const dir=await mkdtemp(join(tmpdir(),'team-local-'));
const proc=spawn(process.execPath,['dist/node.mjs'],{cwd:host,windowsHide:true,env:{
 SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:process.env.TEMP,NODE_ENV:'production',
 PORT:String(port),HOST:'127.0.0.1',ADMIN_EMAIL:email,ADMIN_PASSWORD:password,ADMIN_ROLE:'owner',
 SESSION_SECRET:randomUUID(),APP_DB_URL:'file:'+join(dir,'test.db').replaceAll('\\','/')
},stdio:'ignore'});
let browser,page;
try{
 for(let i=0;i<60;i++){
  assert.equal(proc.exitCode,null);
  if(await fetch(origin+'/frontbase-admin/login').then(r=>r.ok,()=>false))break;
  await new Promise(r=>setTimeout(r,300));
 }
 browser=await chromium.launch({headless:true,args:['--disable-gpu']});
 const ctx=await browser.newContext({serviceWorkers:'block',hasTouch:true});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 const anon=await ctx.request.get(origin+'/api/visitors/report');console.log('Anonymous report',anon.status());assert([401,403].includes(anon.status()));
 const res=await ctx.request.post(origin+'/api/auth/login',{data:{email,password},headers:{origin}});
 assert.equal(res.status(),200);
 const cookie=res.headers()['set-cookie'].split(';')[0];
 const split=cookie.indexOf('=');
 await ctx.addCookies([{name:cookie.slice(0,split),value:cookie.slice(split+1),url:origin,httpOnly:true}]);
 const report=async()=>{const r=await ctx.request.get(origin+'/api/visitors/report?days=7',{headers:{cookie}});assert.equal(r.status(),200);return r.json()};
 assert.equal((await report()).state.policy.rules[0].percent,0);
 page=await ctx.newPage();page.setDefaultTimeout(15000);
 page.on('pageerror',e=>console.log('pageerror',e.message.slice(0,140)));
 const go=path=>page.goto(origin+'/frontbase-admin/'+path,{waitUntil:'domcontentloaded'});
 const teamPath='users?tab=team';
 const email2='member@example.invalid',pw=randomUUID()+'aA1!';
 await go(teamPath);
 const add=page.getByRole('button',{name:'Add member',exact:true});
 await add.waitFor();
 await page.setViewportSize({width:390,height:840});
 await add.click();
 await page.getByLabel('Email address').fill(email2);
 await page.locator('#team-role').selectOption('team_viewer');
 await page.getByRole('button',{name:'Create link'}).click();
 const link=await page.locator('input[readonly]').inputValue();
 assert(link.startsWith(origin+'/frontbase-admin/activate-team#'));
 await page.getByRole('button',{name:'Done'}).click();
 const second=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
 await second.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 const join=await second.newPage();join.setDefaultTimeout(12000);
 await join.goto(link,{waitUntil:'domcontentloaded'});
 await join.getByText('Private invitation loaded').waitFor();
 assert(!join.url().includes('#'));
 assert.equal(await join.locator('input[name=email]').inputValue(),email2);
 await join.reload();
 await join.getByText('Private invitation loaded').waitFor();
 assert.equal(await join.locator('input[name=email]').inputValue(),email2);
 assert.equal(await join.getByLabel('Activation code',{exact:true}).count(),0);
 await join.locator('input[name=password]').fill(pw);
 await join.locator('input[name=confirm]').fill(pw);
 await join.getByRole('button',{name:'Activate account'}).click();
 await join.getByText('Account activated').waitFor();
 console.log('Mobile private link creation, fragment cleanup and activation passed');
 const result=await second.request.post(origin+'/api/auth/login',{headers:{origin},data:{email:email2,password:pw}});
 assert.equal(result.status(),200);
 const token=result.headers()['set-cookie'].split(';')[0];
 await second.addCookies([{name:token.split('=')[0],value:token.slice(token.indexOf('=')+1),url:origin,httpOnly:true}]);
 const auth=await second.request.get(origin+'/api/account/authenticator/');
 assert.equal(auth.status(),200);
 if((await auth.json()).required){
    const api=(path,data)=>second.request.post(origin+path,{headers:{origin},data});
    const {secret,ticket}=await (await api('/api/account/authenticator/options/',{password:pw})).json();
    function otp(offset){
        const abc='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        const bits=[...secret].map(c=>abc.indexOf(c).toString(2).padStart(5,'0')).join('');
        const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)+offset));
        const mac=createHmac('sha1',Buffer.from(bits.match(/.{8}/g).map(v=>parseInt(v,2)))).update(counter).digest();
        return String((mac.readUInt32BE(mac[19]&15)&0x7fffffff)%1000000).padStart(6,'0');
    }
    assert.equal((await api('/api/account/authenticator/confirm/',{ticket,code:otp(0),saved:true})).status(),200);
    const login=await api('/api/auth/login',{email:email2,password:pw,authenticator_code:otp(1)});
    assert.equal(login.status(),200);
    const reset=login.headers()['set-cookie'].split(';')[0];
    await second.addCookies([{name:reset.split('=')[0],value:reset.slice(reset.indexOf('=')+1),url:origin,httpOnly:true}]);
 }
 await join.goto(origin+'/frontbase-admin/users?tab=team');
 await join.getByRole('heading',{name:'Team workspace'}).waitFor();
 assert.equal(await join.getByRole('button',{name:'Add member'}).count(),0);
 assert.ok([401,403].includes((await second.request.get(origin+'/api/team')).status()));
 assert.equal((await second.request.get(origin+'/api/team/pages')).status(),200);
 await page.reload();await add.waitFor();
 await page.getByText(email2,{exact:true}).first().waitFor();
 const roster=await (await ctx.request.get(origin+'/api/team')).json();
 const member=roster.members.find(m=>m.email===email2);
 assert(member?.managed);
 const removed=await ctx.request.post(origin+'/api/team/member',{headers:{origin},data:{id:member.id,role:null}});
 assert.equal(removed.status(),200);
 assert.equal((await second.request.get(origin+'/api/auth/me')).status(),401);
 console.log('Independent member sign-in, Viewer pages, owner denial, session invalidation and removal passed');
 await second.close();
} finally{
 await browser?.close();
 if(proc.exitCode===null){const done=once(proc,'exit');proc.kill();await done}
 await rm(dir,{recursive:true,force:true,maxRetries:3});
}