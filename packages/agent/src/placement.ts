/** Resolve compute BEFORE assembling a turn. The returned destination feeds
 * Context and Permissions. A preference never grants access to a destination. */
export type ResourceKind='wasm'|'webgpu'|'docker-cpu'|'docker-gpu'|'on-premises'|'serverless'|'dedicated';
export type Boundary='device-only'|'self-host-only'|'approved-cloud';
type Destination='browser'|'docker'|'remote';
const kinds:Record<ResourceKind,Destination>={
    wasm:'browser',webgpu:'browser','docker-cpu':'docker','docker-gpu':'docker',
    'on-premises':'remote',serverless:'remote',dedicated:'remote',
};
export interface Resource {
    id:string;kind:ResourceKind;region:string;model:string;revision:string;
    context:number;available:boolean;qualified:boolean;
    vision:boolean;tools:boolean;costMicros:number;latencyMs:number;
}
export interface ComputeGrant {
    tenant:string;agent:string;revision:string;
    boundary:Boundary;approved:readonly string[];regions:readonly string[];
    maxMicros:number;order:'latency'|'cost'|'priority';
}
export interface Workload {model:string;revision:string;window:number;tools:boolean;vision:boolean}
const integer=(v:number)=>Number.isSafeInteger(v)&&v>=0;
function validGrant(p:ComputeGrant){
    return p&&[p.tenant,p.agent,p.revision].every(s=>typeof s==='string'&&s.trim())&&
        ['device-only','self-host-only','approved-cloud'].includes(p.boundary)&&
        ['latency','cost','priority'].includes(p.order)&&integer(p.maxMicros)&&
        [p.approved,p.regions].every(a=>Array.isArray(a)&&a.length<=128&&a.every(s=>typeof s==='string'&&s.trim()));
}
export function selectCompute(p:ComputeGrant,work:Workload,resources:readonly Resource[]){
    if(!validGrant(p)||!integer(work.window)||!work.window||typeof work.revision!=='string'||!work.revision.trim()||
        typeof work.model!=='string'||!work.model.trim()||
        typeof work.vision!=='boolean'||typeof work.tools!=='boolean'||resources.length>128||
        new Set(resources.map(r=>r.id)).size!==resources.length)throw Error('Invalid compute configuration');
    const candidates=resources.filter(r=>{
        if(typeof r.kind!=='string'||!Object.hasOwn(kinds,r.kind)||!p.approved.includes(r.id)||!p.regions.includes(r.region)||
           r.available!==true||r.qualified!==true||r.model!==work.model||r.revision!==work.revision||
           !integer(r.context)||r.context<work.window||(work.vision&&r.vision!==true)||(work.tools&&r.tools!==true)||
           !integer(r.costMicros)||r.costMicros>p.maxMicros||!Number.isFinite(r.latencyMs)||r.latencyMs<0)return false;
        if(p.boundary==='device-only')return kinds[r.kind]==='browser';
        return p.boundary==='approved-cloud'||(r.kind!=='serverless'&&r.kind!=='dedicated');
    });
    const rank=(r:Resource)=>p.order==='cost'?r.costMicros:p.order==='latency'?r.latencyMs:p.approved.indexOf(r.id);
    const best=candidates.sort((a,b)=>rank(a)-rank(b)||p.approved.indexOf(a.id)-p.approved.indexOf(b.id))[0];
    if(!best)throw Error('No authorized compute resource');
    return Object.freeze({resource:Object.freeze({...best}),destination:kinds[best.kind],tenant:p.tenant,
        agent:p.agent,revision:p.revision});
}

/** Portable pins contain no endpoints, credentials, grants or local file paths.
 * The caller resolves current host inventory and permissions at import time. */
export function exportPin(work:Workload,r:Resource){
    const {model,revision,window,tools,vision}=work;
    return JSON.stringify({version:1,model,revision,window,tools,vision,resource:r.id,kind:r.kind});
}
export function importPin(text:string,grant:ComputeGrant,resources:readonly Resource[]){
    if(typeof text!=='string'||text.length>4096)throw Error('Invalid compute pin');
    const p=JSON.parse(text);
    if(!p||p.version!==1||typeof p.kind!=='string'||Object.keys(p).sort().join(',')!=='kind,model,resource,revision,tools,version,vision,window'||
       ![p.model,p.revision,p.resource].every(s=>typeof s==='string'&&!!s.trim()))throw Error('Incompatible compute pin');
    const workload:Workload={model:p.model,revision:p.revision,window:p.window,tools:p.tools,vision:p.vision};
    const match=resources.filter(r=>r.id===p.resource);
    if(match.length!==1||match[0]!.kind!==p.kind)throw Error('Host resource changed');
    return {workload,selection:selectCompute(grant,workload,match)};
}

/** The host stores these two pins per agent. A failed update leaves both intact. */
export function updatePin(previous:{current:string;prior?:string}|null,next:string|'rollback',
    grant:ComputeGrant,resources:readonly Resource[]){
    const text=next==='rollback'?previous?.prior:next;
    if(!text)throw Error('No previous compute pin');
    const {workload,selection}=importPin(text,grant,resources);
    const current=exportPin(workload,selection.resource);
    return {current,prior:previous?.current===current?previous.prior:previous?.current};
}
