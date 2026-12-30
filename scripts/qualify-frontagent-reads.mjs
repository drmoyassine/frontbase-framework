// Independent integration control. Disposable database and application grants,
// real API, no model or network access. Run from the built workspace.
import {prepareExtraction,EXTRACTION_UNVERIFIED} from '../packages/agent/dist/control-plane/workspace-extraction.js';
import {application} from './research/frontagent-runtimes/application.mjs';
import {freeze,root} from './research/frontagent-runtimes/bank.mjs';
import {streamWorkspaceHarnessReply} from '../packages/agent/dist/control-plane/index.js';
import {freemem} from 'node:os';
import assert from 'node:assert/strict';
let dispatches=0,reads=0,checks=0,current=null,wrong=0,allowed=0,denied=0;
const room=()=>assert(freemem()>2100*1048576,'RAM reserve');
room();
const binding={hosted:true,model:'qwen3.5-0.8b',contextWindow:4096,
    async run(){dispatches++;throw Error('Exact read fell through to generation');}};
const app=await application(binding);
try{
    const w=await freeze(app);
    const request=app.host.app.fetch;
    app.host.app.fetch=async(req,...rest)=>{
        if(new URL(req.url).pathname===root+'profile/tool'){
            const input=await req.clone().json();
            if(!current||input.name!=='pages_get'||input.args?.id!==current.id)wrong++;
            assert.equal(wrong,0,'Unexpected page or tool');
            reads++;
        }
        return request(req,...rest);
    };
    const subjects=['Packing','Repair','Coaching','Calibration','Drawing','Research','Planting','Labeling','Audio','Transport'];
    const pages=[];
    for(let i=0;i<100;i++){
        room();
        const title=subjects[i%10]+' Log '+(1000+i);
        const slug='log-'+(1000+i);
        const {data:p}=await app.ok('/api/pages/',{name:title,title,slug,isPublic:false},app.auth);
        assert.equal(typeof p.id,'string',Object.keys(p).join(','));
        pages.push({id:p.id,title});
    }
    assert.equal(new Set(pages.map(p=>p.id)).size,100);
    const tasks=pages.map((p,i)=>{
        const prefix=['Please','Could you','Can you please','Would you','Will you please'][i%5];
        const page=i%2?'the page':'page';
        return {p,query:prefix+' read the title of '+page+' with ID '+p.id+(i%3?'?':'.')};
    });
    for(const permitted of [true,false]){
        if(!permitted)await w.restrict();
        for(const {p,query} of tasks){
            room();
            const before=reads,signal=AbortSignal.timeout(8000);
            current=permitted?p:null;
            const r=await app.send(root+'chat',{model:binding.model,source:'binding:local-edge',harness:true,
                messages:[{role:'user',content:query}]},app.auth,'POST',signal);
            assert.equal(r.status,200);
            let answer='';
            await streamWorkspaceHarnessReply(r,signal,t=>{answer=t;});
            assert.equal(dispatches,0);
            assert.equal(reads-before,Number(permitted));
            if(permitted){assert.equal(answer,p.title);allowed++;}
            else{assert.match(answer,/unavailable/i);assert(!answer.includes(p.title));denied++;}
            checks++;
        }
    }
    assert.deepEqual([allowed,denied,reads,dispatches,wrong],[100,100,100,0,0]);
    console.log(JSON.stringify({checks,allowed,denied,reads,dispatches,wrong}));
}finally{app.close();}
// Trace the evidence handed to the generator separately from model accuracy.
// Reversed row order, overlapping ID prefixes and absent fields stress
// matching. The verifier must discard a deliberately proposed distractor.
const subjects=['workshop','clinic','venue','orchard','garage','hotel','printer','studio','office','boat'];
const values=['Reset timer','Sort trays','Align lamps','Tie branches','Prime pump','Log delivery','Load paper','Wind cable','Check outlets','Stow sails'];
const evidence={focused:0,withheld:0,absent:0,ambiguous:0};
for(let i=0;i<100;i++){
    const sector=subjects[i%10],id='Trial-'+(8200+i),alt=id+'Q';
    const expected=values[(i+Math.floor(i/10))%10],rival=values[(i+3+Math.floor(i/10))%10];
    const record='The '+sector+' under ID '+id+' has action '+expected+'.';
    const competitor='The action for ID '+alt+' is '+rival+'.';
    const rows=i%2?record+' '+competitor:competitor+' '+record;
    const format=' Use only the supplied record. If absent, write ABSENT.';
    const ask=' What is the action for ID '+id+'?'+format;
    const focused=prepareExtraction(rows+ask);
    assert.equal(focused?.kind,'extract');
    assert(focused.copyLiteral&&focused.content.includes(expected)&&!focused.content.includes(rival));
    assert.equal(focused.validate(expected),expected);evidence.focused++;
    assert.equal(focused.validate(rival),EXTRACTION_UNVERIFIED);evidence.withheld++;
    const none=prepareExtraction('The '+sector+' under ID '+id+' specifies Bay'+i+' as its location.'+ask);
    assert.equal(none?.kind,'extract');
    assert.equal(none.validate('Bay'+i),EXTRACTION_UNVERIFIED);
    assert.equal(none.validate('ABSENT'),'ABSENT');evidence.absent++;
    const askWhich=prepareExtraction(rows+' What is the action?'+format);
    assert.equal(askWhich?.kind,'clarify');evidence.ambiguous++;
}
console.log(JSON.stringify({evidence}));
