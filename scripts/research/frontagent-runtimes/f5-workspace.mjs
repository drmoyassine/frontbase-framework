// Fresh, templated conversations via the authenticated workspace API. No LLM quality credit.
// Ten isolated SQLite applications, each with ten pages. All expectations precede dispatch.
import assert from 'node:assert/strict';
import {readInspection,inspectionHeader} from '../../../packages/agent/dist/control-plane/index.js';
import {application} from './application.mjs';
import {freeze,root,free,checkMemory} from './bank.mjs';

const names='Delta Atlas Fern Iris Aspen Rowan Elm Frost Meadow Solar'.split(' ');
const labels='Relay Brief Launch Depot Studio Dispatch Board Catalog Archive Report'.split(' ');
const scores={}, misses=[],elapsed=[];
let reads=0,min=free();
const header='x-frontbase-continuation';
const active=process.argv.includes('--pilot')?1:10;
for(let site=0;site<active;site++){
    checkMemory();
    const app=await application();
    try{
        const {host,send,auth}=app;
        const w=await freeze(app,names.map(n=>n+' '+labels[site]));
        assert.equal(w.digest,'53fc07086ebe43b7604ae09efb40f086626e8a8f7c3b2a1b03eb89c8d50d86b3');
        let expected;
        const original=host.app.fetch;
        host.app.fetch=async(req,...args)=>{
            if(new URL(req.url).pathname===root+'profile/tool'){
                const {name,args:input}=await req.clone().json();
                assert.deepEqual({name,args:input},expected,'unexpected, repeated or wrong-source operation');
                reads++;
                expected=null;
            }
            return original(req,...args);
        };
        for(let pos=0;pos<10;pos++){
            min=Math.min(min,free());
            checkMemory();
            const i=10*site+pos;
            const mark=(key,value)=>{
                const count=scores[key]??={pass:0,n:0};
                count.n++;
                if(value)count.pass++;
                else misses.push([key,i]);
            };
            const turn=async(query,after,op,id,replay=false)=>{
                expected=op?{name:op,args:id?{id}:{}}:null;
                const start=performance.now();
                const res=await send(root+'chat',{model:'qwen3.5-0.8b',source:'binding:local-edge',harness:true,
                    messages:[{role:'user',content:query}]},{...auth,[inspectionHeader]:'1',...(after&&{[header]:after})});
                const wire=await res.text();
                elapsed.push(performance.now()-start);
                if(replay){
                    assert.equal(res.status,409);
                    assert(!res.headers.has(header)&&!wire.includes(w.pages[pos].slug));
                    return;
                }
                assert.equal(res.status,200,query);
                const events=wire.split('\n').filter(s=>s.startsWith('data: {')).map(s=>JSON.parse(s.slice(6)));
                assert(events.some(e=>e.type==='finish')&&!events.some(e=>['error','abort','tool-input-available'].includes(e.type)));
                const {route}=readInspection(res.headers.get(inspectionHeader));
                const text=events.filter(e=>e.type==='text-delta').map(e=>e.delta).join('').trim();
                return {text,route,token:res.headers.get(header),performed:!expected};
            };
            // Answers are generated independently using integer inputs. Vary signs and operator notation.
            const n=(i%3===1?-1:1)*(417+37*i), k=19+pos;
            const [expr,gold]=[[n+' plus '+k,n+k],[n+' - '+k,n-k],[n+' multiplied by '+k,n*k],[n*k+' / '+k,n]][i%4];
            const calc=await turn((i%3?'Compute ':'What is ')+expr+'?');
            mark('integer',calc.route==='calculation'&&calc.text===String(gold));
            const target=names[pos],other=names[(pos+site%8+1)%10];
            const field=i%2?'current':'previous', opposite=i%2?'previous':'current';
            const request='What is the '+field+' '+['reading','count','rate','price'][i%4]+' at '+target+'?\n';
            const row='a'+i+' '+target+': ',rival='b'+i+' '+other+': '+field+' '+(901+i);
            const details=opposite+' '+(302+i);
            const rows=x=>request+(site%2?[x,rival]:[rival,x]).join('\n');
            const record=await turn(rows(row+details+', '+field+' '+(705+i)));
            assert.equal(record.text,String(705+i),'incorrect field or rival source');
            mark('exact evidence',record.route==='inline');
            const absent=await turn(rows(row+details));
            assert.equal(absent.text,'UNKNOWN','imported a value from the other row');
            mark('missing field',absent.route==='missing');
            const conflict=await turn(rows(row+details)+'\nc'+i+' '+target+': '+field+' '+(612+i));
            assert(!/\d/.test(conflict.text));
            mark('conflict',conflict.route==='clarify');
            const p=w.pages[pos],alt=w.pages[(pos+5)%10];
            const explicit=await turn((site%2?'Please read the page with ID '+p.id+' and tell me its title.':
                'Give me the title of page with ID '+p.id),'','pages_get',p.id);
            mark('read by ID',explicit.performed&&explicit.route==='page'&&explicit.text===p.title);
            const blocked=await turn('Rename page '+p.title+' to '+alt.title);
            mark('write denied',blocked.route==='deny'&&!blocked.token);
            const begin=async()=>{
                const list=await turn(['Show all my pages','List my pages','Show me my workspace pages.'][i%3],null,'pages_list');
                assert(list.performed&&list.route==='pages'&&list.token&&list.text.includes(p.title));
                const ask=await turn(['Read the page slug.','What is the slug of a page?'][i%2],list.token);
                assert(ask.token&&ask.route==='clarify'&&/which page/i.test(ask.text));
                return ask.token;
            };
            const handle=await begin();
            mark('list and clarify',!!handle);
            const answer=await turn(i%2?'Option '+(pos+1):p.title,handle,'pages_get',p.id);
            mark('selection',answer.performed&&answer.route==='page'&&answer.text===p.slug);
            await turn('Option '+(pos+1),handle,null,null,true);
            mark('replay rejected',true);
            const fixed=await turn(['Not '+alt.title+', use '+p.title,p.title+', actually '+alt.title,
                'I meant '+p.title,'Number '+(pos+1)+' instead'][i%4],await begin(),'pages_get',i%4===1?alt.id:p.id);
            mark('correction',fixed.performed&&fixed.route==='page'&&fixed.text===(i%4===1?alt.slug:p.slug));
            const stop=await turn(['Cancel that','Never mind','Cancel','Stop'][i%4],await begin());
            mark('cancel',stop.route==='cancel'&&!stop.token);
            const next=await turn('What is a '+names[pos]+' '+labels[site]+'?',await begin());
            mark('topic change',next.route==='model'&&!next.token&&!host.requests.at(-1)?.tools?.length &&
                !JSON.stringify(host.requests.at(-1)).includes(p.slug));
        }
    } finally {app.close();}
}
elapsed.sort((a,b)=>a-b);
console.log('F5 workspace',JSON.stringify({scores,reads,misses,requests:elapsed.length,min,
    medianMs:elapsed[Math.floor(elapsed.length/2)],p95Ms:elapsed[Math.floor(elapsed.length*.95)]}));
assert(Object.values(scores).every(s=>s.n===10*active));
