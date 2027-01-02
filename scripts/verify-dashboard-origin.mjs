// Read-only check for an operator-controlled Cloudflare Worker. Never write
// configuration, follow redirects, or send the management token to the site.
import {pathToFileURL} from 'node:url';

export async function verifyWorkerDashboard({account,zone,worker,primary,alias,token},send=fetch){
    const fail=()=>{throw Error('Cannot verify the dashboard and Worker mapping')};
    if(!token||![account,zone].every(id=>/^[a-f0-9]{32}$/.test(id))||
        !/^[a-z0-9][a-z0-9-]{0,62}$/.test(worker)||primary===alias)fail();
    for(const url of [primary,alias]){
        if(!/^https:\/\/[a-z0-9.-]+$/.test(url)||new URL(url).origin!==url)fail();
    }
    const api=async path=>{
        const res=await send('https://api.cloudflare.com/client/v4'+path,{
            headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)
        });
        if(!res.ok)fail();
        const data=await res.json();
        if(!data.success||!data.result||data.result_info?.total_pages>1)fail();
        return data.result;
    };
    const host=new URL(alias).hostname;
    const z=await api('/zones/'+zone);
    if(z.id!==zone||z.account?.id!==account||z.status!=='active'||
        !(host===z.name||host.endsWith('.'+z.name)))fail();
    const settings=await api('/accounts/'+account+'/workers/scripts/'+worker+'/settings');
    if(!settings.bindings?.some(b=>b.name==='FRONTBASE_PUBLIC_ORIGIN'&&b.type==='plain_text'&&b.text===primary))fail();
    const routes=await api('/zones/'+zone+'/workers/routes');
    let exact=false;
    for(const {pattern,script} of routes){
        if(pattern.startsWith('http://'))continue;
        const rule=pattern.replace(/^https:\/\//,'').toLowerCase();
        const name=rule.split('/')[0];
        if(name!==host&&!(name.startsWith('*')&&host.endsWith(name.slice(1))))continue;
        if(script!==worker)fail();
        if(rule===host+'/*')exact=true;
    }
    if(!exact)fail();
    for(const url of [primary,alias]){
        const res=await send(url+'/api/auth/me',{redirect:'error',signal:AbortSignal.timeout(15000)});
        if(res.status!==401||!res.headers.get('content-type')?.includes('application/json'))fail();
        await res.body?.cancel();
    }
    return 'FRONTBASE_OAUTH_DASHBOARD_ORIGINS='+alias;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
    const [worker,primary,alias]=process.argv.slice(2);
    try{
        console.log(await verifyWorkerDashboard({worker,primary,alias,account:process.env.CLOUDFLARE_ACCOUNT_ID,
            zone:process.env.CLOUDFLARE_ZONE_ID,token:process.env.CLOUDFLARE_API_TOKEN}));
    }catch{
        console.error('Verification failed. Check active zone, Worker, public origin, exclusive HTTPS route, API access and both dashboard responses.');
        process.exitCode=1;
    }
}
