import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {guarded,fence} from './bridge.mjs';
const load=f=>import(pathToFileURL(resolve(process.env.SOURCE_ROOT??'.','scripts/research',f+'.mjs')));
const {installCandidate}=await load('frontagent-clarification/bridge');
const {parseRead}=await load('frontagent-routing/policy-shim');
const labels=[['pages_get','Get page'],['styles_get','Get theme'],['engine_info','Get edge engine'],['pages_list','List pages'],['engine_status','Local Edge health'],['pages_update','Rename page']];
export const base=()=>({defaultPrompt:'smart',tools:labels.map(([name,label])=>({name,label,write:name==='pages_update'})),
    profile:{systemPrompt:'smart',skills:[],tools:labels.map(t=>t[0])}});
export const sample=[{name:'Lichen',id:'ax'},{name:'Glacier',id:'bz'},{name:'Nimbus',id:'cu'}];
const stub={decision:{intent:'pages_get',can:true,confidence:1}};
let compiled;
export async function fixture(choices=sample){
    const reads=[],registry=base(),controller=new AbortController();
    const frame={sequence:0,scope:{workspace:'w',user:'u',session:'s',agent:'a',revision:'r',permissions:'p',chat:'c'},choices};
    const window={frame,parseDirect:parseRead,previous:()=>({kind:'answer',direct:true}),recordRead:(_,arg)=>reads.push(arg.id)};
    if(!compiled)await installCandidate(guarded({evaluate:src=>{compiled=new vm.Script('window.intentFence='+fence.toString()+';'+src);}}),'v10');
    compiled.runInNewContext({window,structuredClone,DOMException});
    let callback=()=>{};
    const turn=async(q,event)=>{
        if(event==='restart')window.resumeClarifier();
        if(event!=='replay')frame.sequence++;
        if(event==='refresh')frame.choices=choices.slice().reverse();
        if(['workspace','account','revision','logout','revoke'].includes(event))frame.scope.permissions='new';
        const result=await window.current(q,registry.tools,stub,registry,{
            signal:controller.signal,tryWorkspaceRead:async s=>{reads.push(parseRead(s).id);callback();return 'read';},
            workspaceTurnConfig:()=>({available:[{name:'pages_get',write:false,run:async({id})=>JSON.stringify({success:true,data:{id,slug:'demo'}})}]})
        });
        return result;
    };
    return {window,registry,turn,reads,controller,change:f=>{callback=f;}};
}
