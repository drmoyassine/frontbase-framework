// Run from repository root. Arguments: scratch directory, label, two dist filenames.
import {appendFileSync,mkdtempSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import assert from 'node:assert/strict';
const [dir,label,A,B]=process.argv.slice(2),cwd=process.argv[1]==='-'?process.cwd():resolve('examples/cf-full');
const file=join(dir,label+'.jsonl');
assert(!existsSync(file));
const ms=t=>Math.round((performance.now()-t)*10)/10;
async function trial(entry,round,arm){
  const reserved=createServer().listen(0,'127.0.0.1');
  await once(reserved,'listening');
  const port=reserved.address().port;
  reserved.close();await once(reserved,'close');
  const origin='http://127.0.0.1:'+port;
  const credentials={email:'fixture@example.com',password:randomBytes(24).toString('base64url')};
  const db=join(mkdtempSync(join(dir,'test-')),'state.db').replaceAll('\\','/');
  const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(path|systemroot|temp|tmp|windir)$/i.test(k))),
    APP_DB_URL:'file:'+db,PORT:String(port),HOST:'127.0.0.1',NODE_ENV:'production',
    SESSION_SECRET:randomBytes(32).toString('hex'),ADMIN_EMAIL:credentials.email,ADMIN_PASSWORD:credentials.password,ADMIN_ROLE:'master_admin'};
  let cookie,page;
  const row={round,arm};
  for(const restart of [false,true]){
    const trace=label==='trace';
    const hook=`import {registerHooks} from 'node:module';
      const files=new Set();
      registerHooks({load(url,c,next){if(url.startsWith('file:')) files.add(url);return next(url,c)}});
      const log=console.log;
      console.log=(...args)=>{if(String(args[0]).includes('CMS listening on'))log('LOADS='+files.size);log(...args)};`;
    const options=trace?['--import=data:text/javascript;base64,'+Buffer.from(hook).toString('base64')]:[];
    const t=performance.now();
    const child=spawn(process.execPath,[...options,'dist/'+entry],{cwd,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    const exited=once(child,'exit');
    let log='';
    child.stderr.resume();
    try{
      await new Promise((ok,bad)=>{
        const timer=setTimeout(()=>bad(Error('boot timeout')),30000);
        child.stdout.on('data',x=>{log+=x;if(log.includes('CMS listening on')){clearTimeout(timer);ok();}});
        exited.then(()=>{clearTimeout(timer);bad(Error('exit'));});
      });
      async function req(path,expected=200,body,auth=false){
        const response=await fetch(origin+path,{method:body?'POST':'GET',redirect:'manual',signal:AbortSignal.timeout(15000),
          headers:{connection:'close',...(auth?{cookie}:{}),...(body?{'content-type':'application/json',origin,'x-frontbase-editor':'1'}:{})},body:JSON.stringify(body)});
        assert.equal(response.status,expected,path);
        if(path==='/api/auth/login') cookie=response.headers.get('set-cookie').split(';')[0];
        return response.text();
      }
      await req('/health');
      row[restart?'restart':'fresh']=ms(t);
      if(trace)row[restart?'restartFiles':'freshFiles']=Number(log.match(/LOADS=(\d+)/)[1]);
      let s=performance.now();
      if(!restart){
        await req('/api/auth/login',200,credentials);row.login=ms(s);s=performance.now();
        await req('/api/pages/',200,undefined,true);row.list=ms(s);s=performance.now();
        const data=JSON.parse(await req('/api/pages/',201,{name:'Fresh Node acceptance',slug:'fresh-node-acceptance',isPublic:true,
          layout_data:{root:{},content:[{id:'fresh-heading',type:'Heading',props:{text:'Fresh Node published marker'}}]}},true));
        page=data.data?.id??data.id;assert(page);row.create=ms(s);s=performance.now();
        await req('/api/pages/'+page+'/publish/local/',200,{},true);row.publish=ms(s);
      }else{
        await req('/api/pages/'+page+'/',200,undefined,true);row.read=ms(s);
      }
      s=performance.now();
      assert((await req('/fresh-node-acceptance')).includes('Fresh Node published marker'));
      row[restart?'renderAgain':'render']=ms(s);
      row[restart?'resumeTotal':'total']=ms(t);
      await req('/api/pages/',401);
    }finally{child.kill();await exited;}
  }
  if(process.argv[1]==='-'){console.log(JSON.stringify(row));return;}
  console.log(row.round,row.arm,row.fresh,row.restart,row.total);
  if(round)appendFileSync(file,JSON.stringify(row)+'\n');
}
if(process.argv[1]==='-'){
  assert(process.getuid()!==0);
  await trial('node.mjs',Number(B),A);
}else for(let i=0;i<=6;i++) for(const arm of i%2?'AB':'BA') await trial(arm==='A'?A:B,i,arm);
