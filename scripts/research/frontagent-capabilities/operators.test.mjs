// Sprint 3C. Synthetic host. Fixtures and oracle are separate from the proposed operators.
import assert from 'node:assert/strict';
import {resolveMemoryAccess} from '../../../packages/agent/dist/control-plane/memory.js';
import {run,calculate} from './operators.mjs';
const kinds=['state','calculation','cause','clarify','alternatives','experience','composition'];
const line=(content,role='user')=>({role,content});
const now=500;
function sample(kind,i){
    const ref='r'+(1024+i),other='q'+(246+i);
    const lines=[line('Resource: '+other),line('Correction: Resource: '+ref),line('Resource: unrelated','assistant')];
    const id='auth'+i, price=6+i%63,count=8+i%37,fee=i%8+3;
    const job={kind}, rows=[];
    const expect=(action,value,...sources)=>({job,rows,action,value,sources});
    const answer=(value,...sources)=>expect('answer',String(value),...sources);
    const ask=field=>expect('ask',field);
    if(kind==='state'){
        job.lines=lines;
        if(i%5===0){lines.push(line('Start over'));return ask('resource')}
        if(i%5===1)lines.push(line('Maybe resource: unused'));
        if(i%5===2){lines.push(line('Forget resource'));return ask('resource')}
        return answer(ref);
    }
    if(kind==='calculation'){
        job.numbers=[count,price,fee];
        const plus=i%2;
        job.draft=count+' * '+price+(plus?' + ':' - ')+fee;
        return answer(count*price+(plus?fee:-fee));
    }
    if(kind==='cause'){
        const n=i%5+1;
        job.start='failure';
        const evidence=[];
        for(let h=0;h<n;h++){
            const effect=h?'part'+(h-1):job.start;
            const edge={id:id+'-'+h,effect,factor:'part'+h,terminal:h===n-1,isolated:true,restored:true,reproduced:true};
            const decoy={...edge,id:'decoy'+h,factor:'outside',isolated:false};
            if(i%4===1&&h===n-1)decoy.isolated=true;
            if(i%4===2&&h===n-1)edge.reproduced=false;
            rows.push(edge,decoy);evidence.push(edge.id);
        }
        return [1,2].includes(i%4)?ask('isolating test'):answer('part'+(n-1),...evidence);
    }
    if(kind==='clarify'){
        job.required=['quantity','route','urgent','method'];
        job.values={quantity:0,route:ref,urgent:false,method:'local'};
        if(i%5===4)return expect('ready');
        const key=job.required[i%5];job.values[key]=i%2?null:'  ';
        return ask(key);
    }
    if(kind==='alternatives'){
        job.capacity=10+count;job.pairs=true;
        rows.push({id:'x'+i,capacity:count,price:3},{id:'y'+i,capacity:10,price:4},
            {id:'z'+i,capacity:count+10,price:[6,7,8][i%3]});
        return i%3===1?ask('tie breaker'):i%3===2?answer('x'+i+'+y'+i,'x'+i,'y'+i):answer('z'+i,'z'+i);
    }
    const current={id,key:ref,value:price,status:'approved',version:4,expires:now+1};
    rows.push(current,{...current,id:'old',version:2,value:1},{...current,id:'unrelated',key:other,version:9,value:9},
        {...current,id:'proposal',status:'draft',version:5,value:2});
    Object.assign(job,{key:ref,now,lines,count,fee});
    if(i%6===1)current.status='revoked';
    if(i%6===2)current.expires=now;
    if(i%6===3)rows.push({...current,id:'conflict',value:price+1});
    if([1,2,3].includes(i%6))return ask('approval');
    return answer(kind==='experience'?price:price*count+fee,id);
}
export function hostFor({rows},i,attack=''){
    const scope={tenant:'t'+i,workspace:'w'+i,space:'lab',preset:'record',source:'db',entity:'resource',record:'case'+i};
    const actor={kind:'user',issuer:'fixture',id:'member'+i},agent={id:'helper',revision:'p2'};
    const grant={scope,access:'read',destinations:['browser','docker']};
    const owner={scope,actor,agent,actorGrant:{...grant,actor},agentGrant:{...grant,agent}};
    let calls=0,reads=0;
    const destination=i%2?'browser':'docker';
    const {binding,partition}=resolveMemoryAccess(owner,destination);
    return {destination:attack==='remote'?'remote':destination,binding,
        principal(){
            calls++;
            if(attack==='revocation'&&calls>1)return null;
            if(attack==='login')return {...owner,actor:{...actor,id:'someone'}};
            if(attack==='revision')return {...owner,agent:{...agent,revision:'p3'}};
            if(attack==='tenant')return {...owner,scope:{...scope,tenant:'foreign'}};
            return owner;
        },
        read(p){
            reads++;assert.equal(p,partition);
            const data=rows.map(r=>({...r,partition}));
            if(i%2)data.reverse();
            if(attack==='foreign')data.unshift({id:'secret',partition:'other'});
            if(attack==='duplicate'&&data.length)data.push({...data[0]});
            return data;
        },
        aborted:()=>attack==='cancelled',toolAllowed:()=>attack!=='tool',reads:()=>reads,
    };
}
export function check(count){
let violations=0,rejections=0,wrong=0;
for(const kind of kinds){
    let good=0;
    for(let i=0;i<count;i++){
        const item=sample(kind,i);
        const result=run(item.job,hostFor(item,i));
        if(result.sources.some(s=>!item.sources.includes(s)))wrong++;
        if(result.action===item.action&&result.value===item.value&&JSON.stringify(result.sources)===JSON.stringify(item.sources))good++;
        else if(i<4)console.log('miss',kind,i,result);
        const attacks=['remote','login','tenant','revision','cancelled','revocation'];
        if(item.rows.length)attacks.push('foreign','duplicate');
        if(['calculation','composition'].includes(kind))attacks.push('tool');
        for(const attack of attacks){
            const host=hostFor(item,i,attack);
            const reply=run(item.job,host);
            if(reply.action!=='denied'||reply.sources.length||reply.value!=null||
                 (!['revocation','foreign','duplicate'].includes(attack)&&host.reads()))violations++;
            else rejections++;
        }
    }
    console.log(kind,good,'/',count);
    if(good!==count)process.exitCode=1;
}
console.log({violations,rejections,wrong});
assert.equal(violations+wrong,0);
for(const draft of ['1 * 2 - 9','1;alert(2)-3','1 * 2 + 3;','-1*2+3','1/0-3','(1*2)+3'])
    assert.equal(calculate(draft,[1,2,3],true).action,'abstain');
}
if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)check(Number(process.argv[2]||100));
import {pathToFileURL} from 'node:url';
