import {z} from 'zod';

type Remote=(url:string,init:RequestInit)=>Promise<any>;
type Named={id:string;name:string};
export type GoogleInventory={
    accounts:Named[];
    properties:(Named&{account:string})[];
    sites:{url:string;permission:string}[];
    partial:boolean;
};
const analytics='https://analyticsadmin.googleapis.com/v1beta';
const search='https://www.googleapis.com/webmasters/v3/sites';
const id=z.string().regex(/^[1-9]\d{0,19}$/);
const label=(max:number)=>z.string().trim().min(1).max(max).regex(/^[^\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+$/);
const displayName=label(100);
const domain=z.string().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/)
    .refine(host=>!/\.(?:localhost|internal|local|lan|home|onion)$/.test(host));
const web=z.string().max(262).toLowerCase().refine(url=>url.startsWith('https://')&&domain.safeParse(url.slice(8).replace(/\/$/,'')).success)
    .transform(url=>url.replace(/\/$/,''));
const site=z.union([web.transform(url=>url+'/'),z.string().toLowerCase().refine(url=>
    url.startsWith('sc-domain:')&&domain.safeParse(url.slice(10)).success)]);
const timeZone=z.string().max(80).regex(/^[A-Za-z][A-Za-z0-9_+/-]*$/).refine(zone=>{
    try{new Intl.DateTimeFormat('en',{timeZone:zone});return true}catch{return false}
});
const currency=z.string().regex(/^[A-Z]{3}$/).refine(code=>Intl.supportedValuesOf('currency').includes(code));
export const googleCreation=z.discriminatedUnion('kind',[
    z.object({kind:z.literal('property'),account:id,name:displayName,timeZone,currency}).strict(),
    z.object({kind:z.literal('stream'),property:id,name:label(255),url:web}).strict(),
    z.object({kind:z.literal('site'),url:site}).strict()
]);
type Creation=z.infer<typeof googleCreation>;
type Created={kind:Creation['kind'];id:string;measurementId?:string;verificationRequired?:boolean};

// The caller binds the grant to the tenant and actor. Only fixed Google API
// origins receive the bearer token. Never follow a provider-supplied page URL.
async function request(send:Remote,token:string,url:string,method:'GET'|'PUT'|'POST'='GET',body?:object){
    if(!token||!/^[!-~]{1,4096}$/.test(token))throw Error('denied');
    try{
        const data=await send(url,{method,headers:{authorization:'Bearer '+token,...(body&&{'content-type':'application/json'})},
            ...(body&&{body:JSON.stringify(body)})});
        if(!data||typeof data!=='object'||Array.isArray(data)||'error' in data)throw Error('invalid response');
        return data;
    }catch(e){
        if(e instanceof Error&&(e.message==='denied'||e.message==='quota'))throw Error(e.message);
        // A lost write response is not proof that the resource wasn't created.
        throw Error(method==='GET'?'unavailable':'uncertain');
    }
}

// Both Admin API lists support pageSize and opaque pageToken. Bound the
// operation even if a provider repeats a token or returns too many records.
async function list(send:Remote,token:string,path:string,key:'accountSummaries'|'dataStreams'){
    const rows:any[]=[],seen=new Set<string>();
    const query=new URLSearchParams({pageSize:'200'});
    for(let page=0;page<5;page++){
        const data=await request(send,token,analytics+path+'?'+query);
        const entries=data[key]===undefined?[]:data[key];
        if(!Array.isArray(entries))break;
        rows.push(...entries.slice(0,200));
        if(entries.length>200)break;
        const next=data.nextPageToken;
        if(next===undefined||next==='')return {rows,partial:false};
        if(typeof next!=='string'||next.length>2048||seen.has(next))break;
        seen.add(next);
        query.set('pageToken',next);
    }
    return {rows,partial:true};
}

function resourceId(value:unknown,prefix:string){
    if(typeof value!=='string'||!value.startsWith(prefix))return;
    const parsed=id.safeParse(value.slice(prefix.length));
    if(parsed.success)return parsed.data;
}
const permissions=new Set(['siteOwner','siteFullUser','siteRestrictedUser','siteUnverifiedUser']);
export async function discoverGoogle(send:Remote,token:string,services:{analytics:boolean;search:boolean}):Promise<GoogleInventory>{
    const accounts=new Map<string,Named>(),properties=new Map<string,Named&{account:string}>(),sites=new Map<string,string>();
    let partial=false;
    if(services.analytics){
        const summaries=await list(send,token,'/accountSummaries','accountSummaries');
        partial=summaries.partial;
        for(const row of summaries.rows){
            const account=resourceId(row?.account,'accounts/'),name=displayName.safeParse(row?.displayName);
            if(!account||!name.success||row.name!==undefined&&row.name!=='accountSummaries/'+account){partial=true;continue}
            if(accounts.has(account)&&accounts.get(account)!.name!==name.data){partial=true;continue}
            accounts.set(account,{id:account,name:name.data});
            if(row.propertySummaries===undefined)continue;
            if(!Array.isArray(row.propertySummaries)){partial=true;continue}
            for(const p of row.propertySummaries){
                if(properties.size>=1000){partial=true;break}
                const property=resourceId(p?.property,'properties/'),display=displayName.safeParse(p?.displayName);
                if(!property||!display.success||p.parent!==undefined&&p.parent!==row.account&&!resourceId(p.parent,'properties/')){
                    partial=true;continue;
                }
                const existing=properties.get(property);
                if(existing&&(existing.account!==account||existing.name!==display.data)){partial=true;continue}
                properties.set(property,{id:property,account,name:display.data});
            }
        }
    }
    if(services.search){
        // Sites.list returns a single unpaginated set. Only the HTTPS root
        // and domain properties supported by the report link are selectable.
        const data=await request(send,token,search);
        const ambiguous=new Set<string>();
        const entries=data.siteEntry===undefined?[]:data.siteEntry;
        if(!Array.isArray(entries)||data.nextPageToken)partial=true;
        if(Array.isArray(entries))for(const row of entries){
            if(sites.size>=1000){partial=true;break}
            if(typeof row?.siteUrl!=='string'){partial=true;continue}
            const url=site.safeParse(row.siteUrl);
            if(!url.success||ambiguous.has(url.data))continue;
            if(!permissions.has(row.permissionLevel)||sites.has(url.data)&&sites.get(url.data)!==row.permissionLevel){
                partial=true;ambiguous.add(url.data);sites.delete(url.data);continue;
            }
            sites.set(url.data,row.permissionLevel);
        }
    }
    return {accounts:[...accounts.values()],properties:[...properties.values()],sites:[...sites].map(([url,permission])=>({url,permission})),partial};
}

const folded=(name:string)=>name.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();

// Use a fresh inventory from the same grant. Reject uncertain duplicate checks
// before issuing the single, separately confirmed creation operation.
export async function createGoogle(send:Remote,token:string,input:Creation,inventory:GoogleInventory):Promise<Created>{
    const parsed=googleCreation.safeParse(input);
    if(!parsed.success)throw Error('invalid');
    if(inventory.partial)throw Error('incomplete');
    const data=parsed.data;
    if(data.kind==='site'){
        if(inventory.sites.some(s=>s.url===data.url))throw Error('duplicate');
        await request(send,token,search+'/'+encodeURIComponent(data.url),'PUT');
        return {kind:'site',id:data.url,verificationRequired:true};
    }
    const name=folded(data.name);
    if(data.kind==='property'){
        if(!inventory.accounts.some(a=>a.id===data.account))throw Error('denied');
        if(inventory.properties.some(p=>p.account===data.account&&folded(p.name)===name))throw Error('duplicate');
        const parent='accounts/'+data.account;
        // A property-level grant can expose a summary without access to its
        // account. Verify the parent separately. Google enforces edit rights on POST.
        const account=await request(send,token,analytics+'/'+parent);
        if(account.name!==parent||account.deleted)throw Error('denied');
        const created=await request(send,token,analytics+'/properties','POST',{
            parent,displayName:data.name,timeZone:data.timeZone,currencyCode:data.currency
        });
        const property=resourceId(created.name,'properties/');
        if(!property||created.parent!==undefined&&created.parent!==parent||created.account!==undefined&&created.account!==parent||
            inventory.properties.some(p=>p.id===property))throw Error('uncertain');
        return {kind:'property',id:property};
    }
    if(!inventory.properties.some(p=>p.id===data.property))throw Error('denied');
    const path='properties/'+data.property+'/dataStreams';
    const streams=await list(send,token,'/'+path,'dataStreams');
    if(streams.partial)throw Error('incomplete');
    for(const stream of streams.rows){
        if(stream?.type==='ANDROID_APP_DATA_STREAM'||stream?.type==='IOS_APP_DATA_STREAM')continue;
        if(stream?.type!=='WEB_DATA_STREAM'||typeof stream.displayName!=='string'||!stream.webStreamData||
            typeof stream.webStreamData!=='object'||Array.isArray(stream.webStreamData))throw Error('incomplete');
        if(folded(stream.displayName)===name)throw Error('duplicate');
        const current=stream.webStreamData.defaultUri;
        if(current===undefined||current==='')continue;
        if(typeof current!=='string'||!URL.canParse(current))throw Error('incomplete');
        if(new URL(current).origin===data.url)throw Error('duplicate');
    }
    const created=await request(send,token,analytics+'/'+path,'POST',{
        displayName:data.name,type:'WEB_DATA_STREAM',webStreamData:{defaultUri:data.url}
    });
    const stream=resourceId(created.name,path+'/'),measurementId=created.webStreamData?.measurementId;
    if(!stream||streams.rows.some(row=>row.name===created.name)||created.type!==undefined&&created.type!=='WEB_DATA_STREAM'||
        measurementId!==undefined&&(typeof measurementId!=='string'||!/^G-[A-Z0-9]{1,24}$/.test(measurementId)))throw Error('uncertain');
    return {kind:'stream',id:stream,...(measurementId&&{measurementId})};
}
