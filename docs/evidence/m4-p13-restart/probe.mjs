// Run on stdin inside the network-disabled test image. One container per pass.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync,writeFileSync,mkdtempSync,existsSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';

const [mode,blocks]=process.argv.slice(2);
assert(['plain','trace','smoke'].includes(mode));
assert(process.getuid()!==0);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const root=mkdtempSync('/data/probe-'),db=root+'/state.db';
const origin='http://127.0.0.1:8787';
const email='fixture@example.com',password=randomBytes(24).toString('hex');
const env={PATH:process.env.PATH,HOST:'127.0.0.1',PORT:'8787',NODE_ENV:'production',
  APP_DB_URL:'file:'+db,SESSION_SECRET:randomBytes(32).toString('hex'),
  ADMIN_ROLE:'master_admin',ADMIN_EMAIL:email,ADMIN_PASSWORD:password};
let cookie,page,seed;
const clock=()=>Number(process.hrtime.bigint())/1e6;
const round=x=>Math.round(x*1000)/1000;

// Diagnostics only. B loads the earlier adapter, D switches off just
// the native migration hook on C. Do not pool with plain timings.
function preload(arm) {
  const times={};
  const mark=globalThis.__mark=name=>{
    const cpu=process.cpuUsage();
    times[name]=[Number(process.hrtime.bigint())/1e6,(cpu.user+cpu.system)/1000];
  };
  mark('preload');
  const old=console.log;
  console.log=(...args)=>{
    if(String(args[0]).includes('CMS listening on')){
      mark('listen');
      if(arm==='B' && !times.oldAdapter) throw Error('old adapter not loaded');
      old('TIMES'+JSON.stringify(times));
    }
    old(...args);
  };
  registerHooks({load(url,ctx,next){
    if(arm==='B'&&url.endsWith('/edge-infra/dist/providers/runners.js')){
      times.oldAdapter=true;
      return {...next(url,ctx),source:readFileSync(new URL('before.js',url))};
    }
    const src=next(url,ctx);
    if(!/\/cf-full\/dist\/(node|imports)\.mjs$/.test(url))return src;
    let code=Buffer.from(src.source).toString();
    function edit(re,s){
      const matches=code.match(re);
      if(matches?.length!==1)throw Error('marker '+String(re));
      code=code.replace(re,s);
    }
    edit(/const stateDb\d* = resolveStateDb\(/g,'globalThis.__mark("state");$&');
    edit(/await migrateUp\(opts\.runner, (\w+)\);/g,
      'globalThis.__mark("migration");'+
      'if(typeof opts.runner.sqliteMigrationTransaction!=="'+(arm==='B'?'undefined':'function')+'")throw Error("unexpected adapter");'+
      'if((await migrateUp('+(arm==='D'?'{...opts.runner,sqliteMigrationTransaction:undefined}':'opts.runner')+',$1)).length)throw Error("pending versions");'+
      'globalThis.__mark("session");');
    edit(/const consoleApp = await createConsole\(/g,'globalThis.__mark("console");$&');
    edit(/const apiApp = await createApiApp\(/g,'globalThis.__mark("api");$&');
    edit(/server = serve\(\s*\n/g,'globalThis.__mark("serve");$&');
    return {...src,source:code};
  }});
}

async function run(arm,block,index,trace=false) {
  if(seed){
    for(const extra of ['-wal','-shm','-journal'])assert(!existsSync(db+extra),'unexpected SQLite sidecar');
    writeFileSync(db,seed);
    assert(readFileSync(db).equals(seed));
  }
  const entry=arm==='B'?'dist/imports.mjs':'dist/node.mjs';
  const loader="import {registerHooks} from 'node:module';import {readFileSync} from 'node:fs';("+preload.toString()+")('"+arm+"')";
  const args=trace?['--import=data:text/javascript;base64,'+Buffer.from(loader).toString('base64'),entry]:[entry];
  const start=clock();
  const child=spawn(process.execPath,args,{env,stdio:['ignore','pipe','pipe']});
  const ended=once(child,'exit');
  let log='',err='';
  child.stderr.on('data',d=>{err=(err+d).slice(-3000)});
  try{
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('timeout')),30000);
      ended.then(()=>{clearTimeout(timer);reject(Error('early exit '+(err.match(/Error: [^\n]{1,100}/)?.[0]??'')))});
      child.stdout.on('data',d=>{log+=d;if(log.includes('CMS listening on')){clearTimeout(timer);resolve()}});
    });
    const listening=clock();
    async function req(path,expected=200,body,auth=false){
      const r=await fetch(origin+path,{method:body?'POST':'GET',redirect:'manual',signal:AbortSignal.timeout(12000),
        headers:{connection:'close',...(auth?{cookie}:{}),...(body?{origin,'content-type':'application/json','x-frontbase-editor':'1'}:{})},
        body:JSON.stringify(body)});
      assert.equal(r.status,expected,path);
      if(path==='/api/auth/login')cookie=r.headers.get('set-cookie').split(';')[0];
      return r.text();
    }
    await req('/health');
    const health=clock();
    if(!seed){
      await req('/api/auth/login',200,{email,password});
      const data=JSON.parse(await req('/api/pages/',201,{name:'Startup test',slug:'startup-test',isPublic:true,
        layout_data:{root:{},content:[{id:'heading',type:'Heading',props:{text:'Restart verification marker'}}]}},true));
      page=data.data?.id??data.id;assert(page);
      await req('/api/pages/'+page+'/publish/local/',200,{},true);
    }
    const value=JSON.parse(await req('/api/pages/'+page+'/',200,undefined,true));
    assert.equal(value.data?.id??value.id,page);
    const read=clock();
    assert((await req('/startup-test')).includes('Restart verification marker'));
    const render=clock();
    await req('/api/pages/',401);
    const row={arm,block,index,listen:listening-start,health:health-start,http:health-listening,
      read:read-health,render:render-read,feature:render-health,total:render-start};
    if(trace){
      const times=JSON.parse(log.match(/TIMES([^\n]+)/)[1]);
      const labels=['preload','state','migration','session','console','api','serve','listen'];
      for(let i=1;i<labels.length;i++){
        const a=labels[i-1],b=labels[i];
        row[a+'Wall']=times[b][0]-times[a][0];
        row[a+'Cpu']=times[b][1]-times[a][1];
      }
      row.cpu=times.listen[1];
    }
    return row;
  }finally{
    child.kill('SIGTERM');
    const [code]=await ended;
    assert.equal(code,0,'graceful shutdown');
  }
}

await run('C',0,0);
seed=readFileSync(db);
assert(seed.length>0);
console.log(JSON.stringify({mode,node:process.version,dbBytes:seed.length,entries:['imports','node'].map(n=>digest(readFileSync('dist/'+n+'.mjs')))}));
const sequences=mode==='plain'?['BCCB','CBBC']:['BDC','CDB','DCB','BCD','CBD','DBC'];
for(const arm of mode==='plain'?'BC':'BCD')await run(arm,0,0,mode!=='plain');
for(let block=1;block<=Number(blocks);block++){
  const order=sequences[(block-1)%sequences.length];
  for(const [i,arm] of [...order].entries()){
    const row=await run(arm,block,i,mode!=='plain');
    console.log(JSON.stringify(row,(_,x)=>typeof x==='number'?round(x):x));
  }
}
