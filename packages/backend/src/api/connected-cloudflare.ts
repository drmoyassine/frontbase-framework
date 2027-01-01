import {z} from 'zod';
import type {Phase2Store} from '../db/phase2-store.js';

export const resourceId=z.string().regex(/^[a-f0-9]{32}$/);
export const providerId=z.string().regex(/^(?:[A-Za-z0-9_-]{1,128}|oauth-setup:[A-Za-z0-9_-]{1,128}:cloudflare:[a-f0-9]{32})$/);
export const workerName=z.string().regex(/^[a-zA-Z0-9_-]{1,63}$/);
const selector=z.object({connection:providerId,account:resourceId.optional(),zone:resourceId.optional()}).strict();
const base='https://api.cloudflare.com/client/v4';
type Send=(url:string,init:RequestInit)=>Promise<any>;
type Choice={id:string;name:string};
const name=(n:unknown)=>typeof n==='string'?n.replace(/[\u0000-\u001f]/g,' ').slice(0,120):'';
const domain=z.string().max(253).regex(/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}$/);

// Resolve the connection within the authenticated tenant on every use.
// Keep the secret and revision local to this request.
type Renew=(id:string)=>Promise<unknown>;
export async function reportingSource(store:Phase2Store,connection:string,renew?:Renew,inspect=false):Promise<{
    token:string;known:Map<string,string>;renewable:boolean;revision:unknown;label:string;
}>{
    const row=await store.getEdgeResource(providerId.parse(connection));
    if(!row||row.kind!=='provider'||row.provider!=='cloudflare'||row.status!=='active')throw Error('reconnect');
    const config=await store.decodeEdgeResourceConfig(row.config);
    const oauth=config.oauth as {refresh_token?:string;expires_at?:number;accounts?:Choice[];provider?:string}|undefined;
    if(oauth?.provider&&oauth.provider!=='cloudflare')throw Error('reconnect');
    const renewable=!!(renew&&oauth?.provider==='cloudflare'&&oauth.refresh_token&&typeof oauth.expires_at==='number');
    if(renewable&&!inspect&&oauth!.expires_at!<=Date.now()+30000){
        await renew!(connection);
        // Re-read the active row after the lease, including its new encrypted revision.
        return reportingSource(store,connection);
    }
    if(oauth?.expires_at!=null&&!(oauth.expires_at>Date.now())&&!(inspect&&renewable))throw Error('reconnect');
    const token=config.access_token??config.api_token??config.apiToken??config.token??config.accessToken;
    if(typeof token!=='string'||!/^[!-~]{8,4096}$/.test(token))throw Error('reconnect');
    const known=new Map<string,string>();
    const account=String(config.account_id??config.accountId??'');
    if(resourceId.safeParse(account).success)known.set(account,name(config.account_name)||account);
    if(Array.isArray(oauth?.accounts))for(const a of oauth.accounts){
        if(resourceId.safeParse(a?.id).success)known.set(a.id,name(a.name)||a.id);
    }
    return {token,known,renewable,revision:row.config,label:name(row.name)};
}

export async function discoverCloudflare(send:Send,store:Phase2Store,input:unknown,renew?:Renew){
    const {connection,account,zone}=selector.parse(input);
    const source=await reportingSource(store,connection,renew);
    const warnings:string[]=[];
    const list=async(path:string,permission:string,pages=false)=>{
        const items:any[]=[];
        try{
            for(let page=1;page<=3;page++){
                const suffix=pages?(path.includes('?')?'&':'?')+'per_page=50&page='+page:'';
                const data=await send(base+path+suffix,{method:'GET',headers:{authorization:'Bearer '+source.token}});
                if(data.success!==true||!Array.isArray(data.result))throw Error('unavailable');
                items.push(...data.result.slice(0,250));
                if(data.result.length>250||page===3&&data.result_info?.total_pages>3){
                    warnings.push('Partial inventory. Enter missing resource details manually.');break;
                }
                if(!pages||!(data.result_info?.total_pages>page))break;
            }
        }catch(e){
            const reason=e instanceof Error?e.message:'';
            warnings.push(reason==='denied'?'Cannot list resources. Check '+permission+'.':
                reason==='quota'?'Cloudflare request limit reached. Try again later.':'Discovery unavailable for '+permission+'.');
        }
        return items;
    };
    const accounts=new Map(source.known);
    for(const a of await list('/accounts','Account Settings Read',true)){
        if(resourceId.safeParse(a?.id).success)accounts.set(a.id,name(a.name)||a.id);
    }
    const selected=account??(accounts.size===1?[...accounts.keys()][0]:undefined);
    const zones:Choice[]=[],workers=new Set<string>();
    let suggested: string|undefined;
    if(selected){
        if(!accounts.has(selected)&&accounts.size&&!warnings.length)throw Error('account');
        const [sites,scripts]=await Promise.all([
            list('/zones?account.id='+selected,'Zone Read',true),
            list('/accounts/'+selected+'/workers/scripts','Workers Scripts Read')
        ]);
        for(const z of sites){
            if(z?.account?.id===selected&&resourceId.safeParse(z.id).success&&domain.safeParse(z.name).success)
                zones.push({id:z.id,name:z.name});
        }
        for(const s of scripts)if(workerName.safeParse(s?.id).success)workers.add(s.id);
        const site=zones.find(z=>z.id===zone)??(!zone&&zones.length===1?zones[0]:undefined);
        if(!zones.length)warnings.push('No zones listed. Check Zone Read or enter the zone ID.');
        if(!workers.size)warnings.push('No Workers listed. Check Workers Scripts Read or enter the Worker name.');
        if(site){
            const routes=await list('/zones/'+site.id+'/workers/routes','Workers Routes Read');
            const matches=new Set<string>();
            for(const r of routes){
                if(!workerName.safeParse(r?.script).success)continue;
                workers.add(r.script);
                if([site.name+'/*','https://'+site.name+'/*'].includes(r.pattern))matches.add(r.script);
            }
            if(matches.size===1)suggested=[...matches][0];
        }
    }
    if((await reportingSource(store,connection)).revision!==source.revision)throw Error('reconnect');
    return {accounts:Array.from(accounts,([id,name])=>({id,name})),account:selected,zones,workers:[...workers].sort(),suggested,warnings};
}

const setupRequest=z.object({host:domain}).strict();
export async function deploymentReport(send:Send,store:Phase2Store,input:unknown,origin:string,renew?:Renew){
    const {host}=setupRequest.parse(input);
    const rows=(await store.listEdgeResources('provider')).filter(row=>row.status==='active'&&
        row.provider==='cloudflare'&&String(row.id).startsWith('oauth-setup:'));
    if(rows.length!==1)throw Error('choose');
    const connection=providerId.parse(rows[0]!.id);
    const source=await reportingSource(store,connection,renew);
    const account=connection.split(':').at(-1)!;
    if(!source.known.has(account))throw Error('choose');
    const inventory=await discoverCloudflare(send,store,{connection,account});
    const sites=inventory.zones.filter(site=>site.name===host||host.endsWith('.'+site.name));
    if(sites.length!==1||inventory.warnings.length)throw Error('choose');
    const zone=sites[0]!.id;
    const routes=await send(base+'/zones/'+zone+'/workers/routes',{method:'GET',headers:{authorization:'Bearer '+source.token}});
    if(!routes.success||!Array.isArray(routes.result)||routes.result_info?.total_pages>1)throw Error('choose');
    const matches=routes.result.filter((r:any)=>[host+'/*','https://'+host+'/*'].includes(r?.pattern));
    if(matches.length!==1)throw Error('choose');
    const worker=workerName.parse(matches[0].script);
    if(!inventory.workers.includes(worker))throw Error('choose');
    if(origin!==host){
        // Custom domain setup from the deployment's own workers.dev address only.
        const sub=await send(base+'/accounts/'+account+'/workers/subdomain',{method:'GET',headers:{authorization:'Bearer '+source.token}});
        if(!sub.success||!sub.result?.subdomain||origin!==worker+'.'+sub.result.subdomain+'.workers.dev')throw Error('choose');
    }
    return {source,data:{connection,account,zone,worker,host}};
}
