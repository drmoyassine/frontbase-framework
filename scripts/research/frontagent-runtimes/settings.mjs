// F2 transport matrix. Real sign-in, profiles, tool routes and streams in an
// isolated workspace. Substitute model output to force the rare race paths.
import assert from 'node:assert/strict';
import {application} from './application.mjs';
import {custom,freeze,root} from './bank.mjs';
import {editWorkspaceStage,inspectionHeader,parseFrontbaseWorkspaceDraft,readInspection} from '../../../packages/agent/dist/control-plane/index.js';

const stream=(tool=false,proposal)=>{
    const delta=tool ? {tool_calls:[{index:0,id:'call_1',type:'function',function:proposal?{name:'pages_update',arguments:JSON.stringify(proposal)}:{name:'pages_list',arguments:'{}'}}]} : {content:'Done.'};
    const data=[{delta,finish_reason:null},{delta:{},finish_reason:tool?'tool_calls':'stop'}];
    return new Response(data.map(row=>'data: '+JSON.stringify({choices:[{index:0,...row}]})+'\n\n').join('')+'data: [DONE]\n\n').body;
};
for(const hosted of [true,false]){
    let packets=[],status=[],behavior,expectedTag,dispatches,changed,attempts,proposal;
    const model=hosted?'qwen3.5-0.8b':'@cf/google/gemma-4-26b-a4b-it';
    const app=await application({hosted,model,contextWindow:4096,async run(_,packet){
        packets.push(packet);
        if(behavior==='race'&&packets.length===1)await changed();
        return stream(!!behavior && packets.length===1,behavior==='write'?proposal:undefined);
    }});
    try {
        const w=await freeze(app);
        // Exercise all fields together, including device-only preferences and legacy
        // skill placement. Saving another runtime's settings must not discard them.
        const all={
            ...custom,
            context:{...custom.context,role:true,working:true,saveChats:true,capture:'manual',
                allocation:{mode:'smart'},memory:{preset:'personal',space:'studio'},
                referenceLimit:3,referencePosition:'before',notes:true,pages:true,savedViews:true,components:true},
            loop:{...custom.loop,mode:'smart',handoff:'ask',fallbackModels:[{source:'test',model:'reviewer'}],
                views:true,skillPosition:'before',directWhen:'followup'}
        };
        const parsed=parseFrontbaseWorkspaceDraft(all);
        assert(parsed.ok,'Device validation rejected published controls');
        assert.deepEqual(parsed.value,all);
        const loop=editWorkspaceStage({...all.loop,directWhen:'never'},'choice',{directWhen:'followup'});
        assert.deepEqual(loop,all.loop);
        await w.publish({...all,loop});
        assert.deepEqual((await w.profile()).profile,all);
        await w.rollback();
        console.log('Round trip and rollback',Object.keys(all.loop).length,'loop,',Object.keys(all.context).length,
            'context,',Object.keys(all.generation).length,'generation fields');
        proposal={id:w.pages[0].id,title:'Unapproved'};
        const original=app.host.app.fetch;
        app.host.app.fetch=async(req,...args)=>{
            const path=new URL(req.url).pathname;
            if(path===root+'profile/tool'){
                attempts++;
                assert.equal(req.headers.get('x-frontbase-routing-tag'),expectedTag);
                assert.equal((await req.clone().json()).name,behavior==='write'?'pages_update':'pages_list');
                if(behavior==='outage')return new Response('PRIVATE_DETAIL',{status:503});
                const response=await original(req,...args);
                status.push(response.status);
                return response;
            }
            if(path.startsWith('/api/pages')){
                dispatches++;
                const response=await original(req,...args);
                if(behavior==='during')await changed();
                return response;
            }
            return original(req,...args);
        };
        async function probe(mode,views,scenario,overrides={}){
            behavior=scenario;
            packets=[];status=[];dispatches=attempts=0;
            const config={...custom,tools:['pages_list','pages_update'],loop:{...custom.loop,mode,views,
                toolCalling:'auto',maxToolSteps:2,maxModelPasses:2,...overrides}};
            if(overrides.directWhen){
                const loop=editWorkspaceStage({...config.loop,directWhen:'never'},'choice',{directWhen:overrides.directWhen});
                assert.deepEqual(loop,config.loop);
                config.loop=loop;
            }
            await w.publish(config);
            const saved=await w.profile();
            assert.deepEqual(saved.profile,config);
            expectedTag=saved.routingTag;
            assert(expectedTag);
            changed=()=>w.publish({...config,name:'Replaced'}); // same grants, different revision
            const response=await app.send(root+'chat',{source:'binding:local-edge',model,harness:true,screen:'settings',
                messages:[{role:'user',content:'List the pages in this workspace.'}]},
                {...app.auth,[inspectionHeader]:'1','x-frontbase-routing-tag':'spoofed'});
            const wire=await response.text();
            const inspection=readInspection(response.headers.get(inspectionHeader));
            assert.equal(response.status,200);
            const exception=overrides.directWhen==='first';
            assert.equal(inspection.branch,exception);
            assert.equal(inspection.mode,exception?'direct':mode);
            assert(!JSON.stringify(inspection).includes(config.systemPrompt));
            const tools=!exception && mode!=='direct' && config.loop.maxModelPasses>1;
            assert.deepEqual(inspection.blocks,['screen',...(tools?['tools']:[]),'instructions','response',...(views?['views']:[])]);
            const names=packets[0].tools?.map(t=>t.function.name)??[];
            assert.deepEqual(names,!tools?[]:config.loop.writePolicy==='review'?['pages_list','pages_update']:['pages_list']);
            assert.equal(response.headers.get('x-frontbase-routing-tag'),names.includes('pages_update')?expectedTag:null);
            assert.equal(packets[0].messages[0].content.includes('OpenUI'),views);
            assert(!JSON.stringify(packets).includes(expectedTag));
            assert(!wire.includes('PRIVATE_DETAIL'));
            if(scenario==='write'){
                assert.match(wire,/reviewChange/);
                assert.match(wire,/Awaiting user review/);
                assert.equal(attempts,0);
                assert.equal(dispatches,0);
                await changed();
                const stale=await app.send(root+'profile/tool',{name:'pages_update',args:proposal,review:true},
                    {...app.auth,'x-frontbase-routing-tag':response.headers.get('x-frontbase-routing-tag')});
                assert.equal(stale.status,409);
                assert.equal(dispatches,0);
                assert(!wire.includes(expectedTag));
            }else if(scenario==='race'||scenario==='during'){
                assert.deepEqual(status,[409]);
                assert.equal(dispatches,scenario==='race'?0:1);
                assert(!JSON.stringify(packets).includes(w.pages[0].title));
                assert(!wire.includes(w.pages[0].title));
                assert.equal(attempts,1);
            }else if(scenario==='outage'){
                assert.equal(attempts,2);
                assert(!JSON.stringify(packets).includes('PRIVATE_DETAIL'));
            }else{
                assert.equal(packets.length,scenario?2:1);
                assert.equal(dispatches,scenario?1:0);
                if(scenario)assert(JSON.stringify(packets[1]).includes(w.pages[0].title));
            }
        }
        for(const mode of ['direct','tools','smart'])for(const views of [false,true])
            await probe(mode,views,mode==='direct'?null:'read');
        await probe('tools',false,null,{maxModelPasses:1});
        await probe('tools',false,null,{directWhen:'first'});
        await probe('tools',false,'read',{directWhen:'followup'});
        await probe('tools',false,'write',{writePolicy:'review'});
        for(const scenario of ['outage','race','during'])await probe('tools',false,scenario);
        await w.rollback();
        console.log('PASS',hosted?'Docker':'remote','modes × views, pass limit, grants, retries, two revocation windows and rollback');
    }finally{app.close();}
}
