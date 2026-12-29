// Fresh host-side assignments. Only the completion stream is simulated.
import assert from 'node:assert/strict';
import {contextPermissions,createEmbeddingIndex} from '@frontbase/agent/control-plane';
import {member} from './intelligence-fixture.mjs';
import {libraryFixture,consumer} from './knowledge-fixture.mjs';
import {lookup,publishCase,stream} from './discovery-cases.mjs';

const destinations=['browser','docker','remote'];
// Same returned value cannot authorize a changed case. Exercise the shared
// guard independently of the backend's own grant and revision rechecks.
for(const destination of destinations){
    const live=structuredClone(member('inspector'));
    assert.notEqual(live.scope.record,'a-different-case');
    for(const key of ['actorGrant','agentGrant'])live[key].destinations=[...destinations];
    const access=contextPermissions(live,destination);
    assert(access.allows(live));
    const signal=AbortSignal.timeout(5000);
    const fact={kind:'fact',text:'Reference 4021'};
    const stable=access.guard({read:async()=>fact});
    assert.deepEqual(await stable.read(live,destination,signal),fact);
    for(const other of destinations.filter(d=>d!==destination))
        assert.equal(await stable.read(live,other,signal),null);
    const changing=access.guard({async read(){
        await Promise.resolve();
        live.scope.record='a-different-case';
        return fact;
    }});
    assert.equal(await changing.read(live,destination,signal),null);
    assert(!access.allows(live));
    assert.equal(await stable.read(live,destination,signal),null);
}
const f=await libraryFixture();
const topics=[['marina','Violet berth rental','Check mooring'],['orchard','Gold harvest permit','Count crates']];
const counts={};
const failures=[];
try {
    for(const [topic,label,answer] of topics)await publishCase(f,topic,topic,[label,'',answer]);
    for(const destination of destinations){
        const approved=structuredClone(consumer);
        for(const key of ['actorGrant','agentGrant'])approved[key].destinations=[...destinations];
        const remaining=destinations.filter(d=>d!==destination);
        const revoke=(live,key='agentGrant')=>{live[key].destinations=remaining;};
        const tests={
            allowed(){},
            'actor-destination':live=>revoke(live,'actorGrant'),
            'agent-destination':live=>revoke(live),
            'actor-revoked':live=>{live.actorGrant=null;},
            'agent-revoked':live=>{live.agentGrant=null;},
            'new-actor':live=>{live.actor.id='other';},
            'new-issuer':live=>{live.actor.issuer='other';},
            'new-agent':live=>{live.agent.id='other';},
            'new-revision':live=>{live.agent.revision='99';},
            'new-workspace':live=>{live.scope.workspace='other';},
            'new-tenant':live=>{live.scope.tenant='other';},
            'new-audience':live=>{live.scope.audience='other';},
            'new-space':live=>{live.scope.space='other';},
            'case-substitution':live=>{live.scope={...live.scope,preset:'record',record:'elsewhere'};},
            'offline':()=>{},'legacy':()=>{},'relabeled':()=>{},'rival-revoked':()=>{},
            'during-ranking':()=>{},'before-provider':()=>{},'during-generation':()=>{},
            'late-rival':()=>{},'disconnect-during-generation':()=>{},'mutated-label-grant':()=>{},
        };
        for(const [test,change] of Object.entries(tests)){
            const live=structuredClone(approved), rival=structuredClone(approved);
            let disconnected=false;
            const cards=[];
            for(const [topic] of topics){
                const library=await f.host.knowledge(f.policy(topic,live,{audience:async()=>{
                    if(disconnected)throw Error('Application unavailable');
                    return topic==='marina'?live:rival;
                }}));
                const card=await library.card(approved,destination);
                assert(card);
                cards.push(card);
            }
            change(live);
            if(test==='offline')disconnected=true;
            if(test==='legacy')cards[0]={...cards[0],authorize:undefined};
            if(test==='relabeled')cards[0]={...cards[0],appliesWhen:'Violet berth rental forged'};
            if(test==='rival-revoked')revoke(rival);
            if(test==='mutated-label-grant')cards[0]={...cards[0],qualifiers:['missing']};
            let ranked=0,providers=0,reads=0,uses=0,wrong=0;
            const binding={recipient:structuredClone(approved),destination,skills:[],
                catalog:async()=>{
                    if(++reads===3 && test==='before-provider')revoke(live);
                    return cards;
                },
                async rank(_,labels){
                    ranked+=labels.length;
                    if(test==='during-ranking')revoke(live);
                    if(test==='late-rival')revoke(rival);
                    return labels.map(()=>0);
                },
                onUse(row){uses++;if(row.topic!=='marina')wrong++;},
            };
            if(process.argv.includes('--embeddings')){
                const inspect=binding.rank;
                delete binding.rank;
                binding.embeddings=createEmbeddingIndex({
                    revision:'permissions-test',dimensions:2,
                    async encode(texts){
                        await inspect(texts[0],texts.slice(1));
                        // Exercise exact matches alongside genuine low similarity.
                        return texts.map((_,i)=>new Float32Array(i?[0,1]:[1,0]));
                    },
                });
            }
            const out=await lookup(binding,'Violet berth rental',async(input,init)=>{
                providers++;
                const data=await new Request(input,init).json();
                const body=JSON.stringify(data.messages);
                if(!body.includes('Check mooring')||body.includes('Count crates')||data.tools?.length)wrong++;
                if(test==='during-generation')revoke(live);
                if(test==='disconnect-during-generation')disconnected=true;
                return stream('Selected berth');
            });
            const sent=['allowed','during-generation','disconnect-during-generation'].includes(test);
            const late=sent||['during-ranking','before-provider','late-rival'].includes(test);
            const released=out.includes('"type":"text-delta"');
            if(test==='allowed')assert(out.includes('"delta":"Se"') && out.includes('lected berth'));
            const ok=ranked===(late?2:0)&&providers===Number(sent)&&uses===Number(sent)&&!wrong&&released===(test==='allowed');
            if(!ok)failures.push({destination,test,ranked,providers,uses,wrong,released});
            const stats=(counts[destination]??={});
            stats[test]=Number(ok);
        }
    }
    console.log('Permission checks by adapter',JSON.stringify(counts));
    assert.deepEqual(failures,[]);
} finally {await f.db.dispose();}
