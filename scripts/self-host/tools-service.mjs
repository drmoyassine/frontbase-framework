// Frontbase-reviewed ESM only. The host verifies entitlements and the registry digest before upload.
import {createServer} from 'node:http';
import {createHash,timingSafeEqual} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdir,writeFile,readFile,rename,unlink} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const expected=Buffer.from('Bearer '+process.env.FRONTBASE_TOOLS_KEY);
if(!process.env.FRONTBASE_TOOLS_KEY || process.env.FRONTBASE_TOOLS_KEY.length<32)throw Error('tools_key_required');
const dir='/home/node/packages';
await mkdir(dir,{recursive:true,mode:0o700});
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const entry=fileURLToPath(new URL('tools-execute.mjs',import.meta.url));
let busy=0;
async function execute(bytes,body){
    if(busy>=3)throw Error('busy');
    busy++;
    try{return await new Promise((resolve,reject)=>{
        const child=spawn(process.execPath,['--permission','--allow-fs-read='+entry,'--max-old-space-size=96',entry],
            {env:{},stdio:['pipe','pipe','ignore'],timeout:11000,killSignal:'SIGKILL'});
        const chunks=[];let size=0;
        child.on('error',reject);
        child.stdout.on('data',c=>{if((size+=c.length)>2000000)child.kill('SIGKILL');else chunks.push(c)});
        child.on('close',code=>code===0?resolve(Buffer.concat(chunks)):reject(Error('module_failed')));
        child.stdin.on('error',reject);
        child.stdin.end(JSON.stringify({source:bytes.toString('base64'),body}));
    })}finally{busy--}
}
createServer(async(req,res)=>{
    const reply=(code,data='')=>res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'}).end(data);
    if(req.method!=='POST'||req.url!=='/mcp')return reply(404);
    const token=Buffer.from(req.headers.authorization??'');
    if(token.length!==expected.length||!timingSafeEqual(token,expected))return reply(403);
    try{
        const chunks=[];let size=0;
        for await(const c of req){if((size+=c.length)>4500000)return reply(413);chunks.push(c)}
        const body=JSON.parse(Buffer.concat(chunks).toString());
        const {sha256,installation}=body.frontbase??{};
        if(!/^[a-f0-9]{64}$/.test(sha256)||!/^[a-f0-9-]{36}$/.test(installation))return reply(400);
        const file=dir+'/'+installation+'-'+sha256+'.mjs';
        if(body.method==='frontbase/remove'){
            await unlink(file).catch(e=>{if(e.code!=='ENOENT')throw e});
            return reply(204);
        }
        const install=body.method==='frontbase/install';
        const bytes=install?Buffer.from(body.params.source,'utf8'):await readFile(file);
        if(bytes.length>2000000||digest(bytes)!==sha256)return reply(409);
        const result=await execute(bytes,install?{...body,method:'tools/list',params:{}}:body);
        const rpc=JSON.parse(result);
        if(rpc.id!==body.id||rpc.jsonrpc!=='2.0')return reply(422);
        if(install){
            if(!rpc.result?.tools?.length)return reply(422);
            const temp=file+'.'+crypto.randomUUID();
            await writeFile(temp,bytes,{mode:0o600,flag:'wx'});await rename(temp,file);
        }
        return reply(200,result);
    }catch{return reply(422)}
}).listen(8787,'0.0.0.0');
