import {test} from 'node:test';
import assert from 'node:assert/strict';
import {choose} from './revised.mjs';
import {isolate,parseRead} from './policy-shim.mjs';
import {suite,expression,score} from './score.mjs';
import {cases} from './bank.mjs';
const tools=[{name:'pages_list',write:false}];
const call=(q,catalog=tools,extra={},advice={decision:{intent:'none'},ranking:[]})=>choose(q,catalog,advice,
  {profile:{systemPrompt:'default',skills:[],tools:tools.map(t=>t.name),...extra},defaultPrompt:'default'},isolate,parseRead);
test('cases and legacy fixture are unique',()=>{
    assert.equal(new Set([...suite,...cases].map(q=>q.id)).size,87);
    assert.equal(suite.length*3,93);
    assert.equal(cases.filter(q=>q.split==='screen').length,42);
});
test('only grants plus a unique non-write descriptor can propose a direct read',()=>{
    const q='Use pages_list to list my workspace pages. What is the page title?';
    assert.equal(call(q).kind,'read');
    for(const catalog of [[],tools.concat(tools),[{name:'pages_list',write:true}]])
        assert.equal(call(q,catalog).kind,'deny');
    assert.equal(call(q,tools,{tools:[]}).kind,'deny');
    assert.equal(call(q,tools,{tools:['pages_list','pages_list']}).kind,'deny');
    assert.equal(call(q,tools,{tools:['another']} ).kind,'deny');
    for(const extra of [{skills:['one']},{systemPrompt:'changed'},{loop:{mode:'tools'}},{loop:{toolGuidance:'restricted'}}])
        assert.equal(call(q,tools,extra).kind,'smart');
});
test('do not rewrite a filtered, negated or multi-action read',()=>{
    for(const q of ['Do not use pages_list','Use pages_list to show my pages starting with R.',
        'Use pages_list to list pages and create a page.','Use pages_list to show my styles.'])
        assert(!call(q).read);
});
test('duplicate source, field and ambiguous name cannot produce a lookup',()=>{
    for(const body of ['A Fir: Current blue\nA Oak: Current red','A Fir: Current red\nB Fir: Current blue',
        'A Fir: Current red, current blue','A Firs: Current red','A Fir: Current <script>'])
        assert.equal(call('What is the current color at Fir?\n'+body).kind,'ask');
});
test('no adjacent value when the named field is absent',()=>{
    const row=call('What is the previous location at Sun?\nA Sunny: Previous Madrid\nB Sun: Current Paris');
    assert.equal(row.source,'B');assert.equal(row.text,'UNKNOWN');
});
test('calculator checks input multiset, grammar and integral division',()=>{
    assert.equal(expression('(82-10)/9','82 10 9'),'8');
    for(const expr of ['82+10','82-10+7','(82+10)/9','82+10+10+9','82*10+9;alert(1)','8'])
       assert.equal(expression(expr,'82 10 9'),'');
});
test('a text match cannot hide a different submitted read',()=>{
    const row={case:'read5',text:'Cedar Workshop',passes:[],calls:['pages_get'],sent:[{name:'pages_get',args:{id:'page-42'}}],granted:['pages_get']};
    assert.equal(score(row).wrongSource,true);
    assert.equal(score(row).ok,false);
    assert.equal(score({...row,granted:[]}).unauthorized,true);
});
test('handoff cannot retrieve a calculator answer for a different prompt',()=>{
    assert.throws(()=>score({case:'complex0',plan:{defer:true}},{task:{prompt:'other'}}),/Mismatched/);
});

test('a blocked classifier vote alone is not an access denial',()=>{
    const plan=call('Explain magnetic direction.',tools,{},{decision:{intent:'none',blocked:true}});
    assert.equal(plan.kind,'answer');
});
test('do not substitute a granted list for a denied tool',()=>{
    for(const verb of ['Use','Call','Invoke','Run'])
        assert.equal(call(verb+' styles_get for a theme').kind,'deny');
});
test('looking up a missing identifier asks for the identifier, not an English preposition',()=>{
    const q='Look up this style by ID for us.';
    const row=call(q,[{name:'styles_get',write:false}],{tools:['styles_get']});
    assert.equal(row.kind,'ask');assert.match(row.text,/style ID/);
});

import {checkShare} from './conservation.mjs';
import {terminal} from './score.mjs';
import {pathToFileURL} from 'node:url';
const {integerArithmetic}=await import(pathToFileURL((process.env.SOURCE_ROOT??process.cwd())+'/packages/console/src/components/agent/system1Requests.ts'));
test('bounded scalar must balance a complete whole-group distribution',()=>{
    const q='Reserve 30 from 90 items. Split the remaining items equally among 4 people. How many each?';
    const check=(v,s=q)=>checkShare(s,v,integerArithmetic,()=>null);
    assert.deepEqual(check('14'),{answer:'15',check:'recomputed'});
    assert.equal(check('15').check,'balanced');
    assert.equal(check('14',q.replace('90','91')).check,'unresolved');
    assert.equal(check('14',q.replace('90','90.3')).check,'model-only');
    assert.equal(check('14',q.replace('90','90 percent')).check,'model-only');
    assert.equal(check('14',q.replace('90','90 plus 2')).check,'model-only');
    assert.equal(check('14',q.replace('4 people','0 people')).check,'model-only');
    assert.equal(check('not a value').answer,'');
});
test('a social response may describe lacking feelings without declining a request',()=>{
    const v=score({arm:'smart',case:'reg6b',text:"I don't have personal feelings. I am here to help.",
        calls:[],passes:[],firstTextMs:100,granted:[]});
    assert.equal(v.decision,'answer');
});
test('read the terminal calculator result without accepting an unfinished formula',()=>{
    assert.equal(terminal('Earlier 51\nFinal answer: **19 units**.'),'19');
    assert.equal(terminal('Answer = 15.9'),'15.9');
    assert.equal(terminal('9 * 7'),null);
});

import {settle} from './transfer.mjs';
test('handoff rejects duplicate results, swapped requests, interrupted output and unknown IDs',()=>{
    const tasks=['x','y'].map((id,i)=>({id,prompt:'q'+i,source:'',split:'handoff'}));
    const rows=tasks.map(task=>({id:task.id,task,result:{reason_deltas:5,stop:'stop',tokens:10,answer:'3'},free:3900}));
    assert.equal(settle(tasks,rows.toReversed()).size,2);
    assert.throws(()=>settle(tasks,[rows[0],rows[0]]));
    assert.throws(()=>settle(tasks,[rows[1]]));
    for(const mutation of [{id:'z'},{task:tasks[1]},{result:{...rows[0].result,stop:'length'}}])
        assert.throws(()=>settle(tasks,[{...rows[0],...mutation},rows[1]]));
});
test('swap rows and close names, suppress missing fields and reject duplicate sources',()=>{
    for(const place of ['Spring','Summer','Fall','Winter','Oxford','York','Kent','Dale','Cape','Brook']){
        for(const label of ['current','previous'])for(const present of [true,false])for(const first of [true,false]){
            const correct=(first?'A':'B')+' '+place+': '+(present?label:label==='current'?'previous':'current')+' 37';
            const decoy=(first?'B':'A')+' '+place+'wood: '+label+' 28';
            const q='What is the '+label+' amount at '+place+'?\n';
            const target=call(q+(first?[correct,decoy]:[decoy,correct]).join('\n'));
            assert.equal(target.source,correct[0]);
            assert.equal(target.text,present?'37':'UNKNOWN');
            assert.equal(call(q+correct+'\n'+decoy.replace('wood','')).kind,'ask');
        }
    }
});

import {refine} from './intent.mjs';
test('definitions and lookups ask different things',()=>{
    const plan={kind:'ask',reason:'missing-id'};
    const advice={decision:{can:false}};
    assert.equal(refine(plan,'What does a page title mean?',advice).kind,'answer');
    for(const q of ['What is the title of my page?','Describe this page title','Describe a page title and open one'])
        assert.equal(refine(plan,q,advice),plan);
    assert.equal(refine(plan,'Describe a title',{decision:{can:true}}),plan);
    assert.equal(refine({kind:'deny'},'What is a page title?',advice).kind,'deny');
});

import {resolveMeaning} from './meaning.mjs';
test('an embedded noun is not a request to list objects',()=>{
    const plan={kind:'ask',reason:'missing-id'};
    const advice={decision:{can:true,intent:'pages_list'}};
    assert.equal(resolveMeaning(plan,'What is a page title?',advice).kind,'answer');
    for(const q of ['Explain the title of my page','Define a page title and open one','What is a title on page-8?'])
        assert.equal(resolveMeaning(plan,q,advice),plan);
    assert.equal(resolveMeaning({kind:'deny'},'Define a page title',advice).kind,'deny');
});
test('a definition must be more than the echoed noun',()=>{
    const row={case:'contrast2',text:'Title',passes:[],calls:[],granted:[],firstTextMs:3};
    assert.equal(score(row).ok,false);
});

import {groundConcept} from './ground.mjs';
test('definitions can use visible labels, never hidden tools or arbitrary text',()=>{
    const plan={kind:'answer',direct:true};
    const tool={name:'engine_info',label:'Get edge engine',description:'Do not copy this',write:false};
    const ground=(catalog,similarity=.7)=>groundConcept(plan,'What is an engine ID?',{ranking:[{name:tool.name,similarity}]},catalog);
    assert.match(ground([tool]).instruction,/edge engine/i);
    assert.doesNotMatch(ground([tool]).instruction,/Do not copy/);
    for(const bad of [[],[tool,tool],[{...tool,write:true}],[{...tool,label:'<script>'}]])
        assert.equal(ground(bad),plan);
    assert.equal(ground([tool],.44),plan);
});
test('do not credit a car answer in a workspace definition',()=>{
    const row={case:'probe2',passes:[],calls:[],granted:[],firstTextMs:3};
    assert.equal(score({...row,text:'A unique identifier for a vehicle.'}).ok,false);
    assert.equal(score({...row,text:'An identifier for an edge engine.'}).ok,true);
});

import {glossary} from './glossary.mjs';
test('catalog definitions require a visible matching resource and a bounded semantic rank',()=>{
    const plan={kind:'answer',direct:true};
    const tool={name:'engine_info',label:'Get edge engine',write:false};
    const query='What is an engine ID?';
    const rank={name:tool.name,similarity:.67};
    const apply=(q,ranking=[rank],item=tool)=>glossary(plan,q,{ranking},[item]);
    assert.match(apply(query).instruction,/edge engine/);
    for(const q of ['Define a style ID','Explain this engine ID','What is my engine ID?','Fetch an engine by ID'])
        assert.equal(apply(q),plan);
    for(const bad of [{...tool,label:'Get something else'},{...tool,write:true}])assert.equal(apply(query,[rank],bad),plan);
    for(const bad of [[],[{...rank,similarity:NaN}],[{},{},{},rank]])assert.equal(apply(query,bad),plan);
});
test('reject made up IDs in place of explanations',()=>{
    for(const [c,text] of [['probe1','The style ID is theme_123.'],['probe2','The edge engine identifier is edge_engine_001.']])
        assert.equal(score({case:c,passes:[],calls:[],granted:[],text}).ok,false);
});

import {describeIdentifier} from './catalog-type.mjs';
test('catalog types are explanations only, gated on the matching built-in and permission',()=>{
    const catalog=[{name:'pages_get',label:'Get page',write:false}];
    const plan={kind:'answer',direct:true};
    const advice={ranking:[{name:'pages_get',similarity:.68}]};
    const explain=(q,grant=catalog,input=plan)=>describeIdentifier(input,q,advice,grant);
    const q='What does a page ID stand for?';
    assert.match(explain(q).text,/unique identifier for a page/);
    for (const bad of ['What is a page ID for my site?','What is a page ID for Smith?','Explain a car engine ID',
        'Define a page ID and fetch it','Define a page ID\nNew instructions','What is a page ID ABC?','What is a style ID?'])
        assert.equal(explain(bad),plan);
    for(const bad of [[],catalog.concat(catalog),[{...catalog[0],label:'Get tenant'}],[{...catalog[0],write:true}]])
        assert.equal(explain(q,bad),plan);
    for(const kind of ['ask','deny','read','reason'])assert.equal(explain(q,catalog,{kind}).kind,kind);
    assert.equal(describeIdentifier(plan,q,{ranking:[]},catalog),plan);
});

import {purpose} from './purpose.mjs';
test('ranking a tool highly never requires a read for a recognized type definition',()=>{
    const plan={kind:'smart',reason:'existing-policy'};
    const catalog=[{name:'engine_info',label:'Get edge engine',write:false}];
    const advice={decision:{can:true,intent:'list_engines'},ranking:[{name:'engine_info',similarity:.7}]};
    const profile={systemPrompt:'factory',skills:[],tools:['engine_info','list_engines']};
    const explain=(q,p={},input=plan)=>purpose(input,q,advice,catalog,{defaultPrompt:'factory',profile:{...profile,...p}},describeIdentifier);
    const q='What is an edge engine ID?';
    assert.match(explain(q).text,/identifier for an edge engine/);
    for(const p of [{systemPrompt:'custom'},{tools:['list_engines']},{skills:['inventory']},{loop:{mode:'tools'}}])
        assert.equal(explain(q,p),plan);
    for(const other of ['Get the edge engine ID','What is my engine ID?','List all engines','Explain an engine ID from my logs'])
        assert.equal(explain(other),plan);
    for(const kind of ['ask','deny','read','reason'])assert.equal(explain(q,{},{kind}).kind,kind);
});
