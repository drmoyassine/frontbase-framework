import {Records,missing,Problem,type Actor,type Ticket} from './records.js';
import {z} from 'zod';

export const kits=['helpdesk','feedback','knowledge'] as const;
export type Kit=typeof kits[number];
export const kitName=z.enum(kits);
export function projectModule(store:Records,actor:Actor,kit:Kit){
    return new Records(store.db,store.cipher,store.now,store.mail,'module:'+actor.scope+':'+kit);
}
export async function modules(store:Records,actor:Actor,manager:boolean,op:string,input:unknown){
    if(op==='install'){
        if(!manager)throw missing();
        const kit=kitName.parse(input);
        const project=projectModule(store,actor,kit);
        await project.put('installation',{owner:actor.key,id:kit,version:0,data:{installed:store.now(),version:1}});
    }
    const installed=[];
    for(const kit of kits)if(await projectModule(store,actor,kit).find('installation',kit))installed.push(kit);
    return {installed};
}
export async function moduleAccess(store:Records,actor:Actor,manager:boolean,kit:Kit,op:string,input:unknown){
    const scoped=projectModule(store,actor,kit);
    if(!await scoped.find('installation',kit))throw missing();
    const desk=['mine','read','change','new','staff.list','staff.read','staff.change','staff.metrics','staff.export'];
    const product=['board','comment','react','staff.post','staff.curate','staff.pending','staff.moderate'];
    if(!(kit==='helpdesk'?desk:product).includes(op))throw missing();
    if(op==='staff.post'&&((input as {article?:unknown})?.article!==(kit==='knowledge')))throw missing();
    return scoped;
}

export async function staffMetrics(store:Records,actor:Actor,exportRows:boolean){
    if(!actor.staff)throw missing();
    const rows=await store.list<Ticket>('ticket',undefined,1001);
    if(rows.length>1000)throw new Problem('Use a smaller queue for this pilot',409);
    const at=Date.parse(store.now());
    const result=rows.map(({id,data:t})=>{
        const start=Date.parse(t.opened),age=Math.max(0,at-start);
        const target=({Urgent:1,High:4,Normal:24,Low:48} as Record<string,number>)[t.priority]!*3600000;
        return {id,state:t.state,opened:t.opened,priority:t.priority,age,
            unassigned:!t.assignee,overdue:!t.resolved&&!t.firstReply&&age>=target,
            response:t.firstReply?Date.parse(t.firstReply)-start:null,
            resolution:t.resolved?Date.parse(t.resolved)-start:null};
    });
    if(exportRows)return result;
    const median=(values:(number|null)[])=>{
        const sorted=values.filter((v):v is number=>v!==null).sort((a,b)=>a-b);
        return sorted.length?(sorted[Math.floor(sorted.length/2)]!+sorted[Math.floor((sorted.length-1)/2)]!)/2:null;
    };
    return {total:result.length,unassigned:result.filter(x=>x.unassigned&&x.resolution===null).length,
        overdue:result.filter(x=>x.overdue).map(x=>x.id),response:median(result.map(x=>x.response)),resolution:median(result.map(x=>x.resolution)),
        oldest:Math.max(0,...result.filter(x=>x.resolution===null).map(x=>x.age))};
}
