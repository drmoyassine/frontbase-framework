import {unstable_dev} from 'wrangler';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';

const {account_id,compatibility_date}=JSON.parse(await readFile(process.env.FRONTAGENT_AI_CONFIG,'utf8'));
const tmp=await mkdtemp(join(tmpdir(),'fb-run-lifetime-'));
const KEY=crypto.randomUUID(),config=join(tmp,'wrangler.json');
let worker;
try{
    const script=fileURLToPath(new URL('./hybrid-worker.mjs',import.meta.url));
    await writeFile(config,JSON.stringify({name:'fb-run-'+KEY.slice(0,10),account_id,compatibility_date,vars:{KEY}}));
    worker=await unstable_dev(script,{config,local:false,port:0,ip:'127.0.0.1',persist:false,logLevel:'warn',envFiles:[],
        experimental:{disableExperimentalWarning:true,disableDevRegistry:true,watch:false}});
    async function send(body){
        const response=await worker.fetch('/',{method:'POST',headers:{'x-test':KEY,'content-type':'application/json'},body:JSON.stringify(body)});
        assert.equal(response.status,200);
        const obj=await response.json();
        assert(obj.colo && !['XX','XXX'].includes(obj.colo));
        return obj;
    }
    let after=null;
    for(let i=0;i<20;i++){
        const id=crypto.randomUUID();
        const start={id,hybrid:'start',targets:[{source:'binding:local-edge',model:'probe'}],after,tag:'8'.repeat(64),mode:'handoff',text:'test'};
        const first=await send(start);
        assert.equal(first.run.state,'running');
        await wait(1000);
        const final=await send({hybrid:'status'});
        assert.equal(final.run?.id,id);
        assert.equal(final.run.state,'completed');
        assert.equal(final.run.reply,'OK');
        assert.equal(final.sends,i+1);
        assert.equal((await send(start)).sends,i+1);
        after=id;
        if((i+1)%5===0)console.log('PASS remote Worker preview',final.colo,i+1);
    }
}finally{
    await worker?.stop();
    await rm(tmp,{recursive:true,force:true});
}
