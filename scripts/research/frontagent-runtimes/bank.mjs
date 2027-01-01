// One frozen editor revision. The active public visitor contract is separate.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {freemem} from 'node:os';
import {WORKSPACE_DEFAULT_PROMPT,workspaceGraph,compileWorkspaceGraph} from '../../../packages/agent/dist/control-plane/index.js';
import {memoryFloor} from './memory-floor.mjs';

export const root='/api/edge-workspace-models/';
export const tools=['pages_list','pages_get'];
const policy={name:'Studio test',systemPrompt:WORKSPACE_DEFAULT_PROMPT,skills:[],tools,
    context:{budget:4096,compact:true},generation:{temperature:0,topP:null,maxOutputTokens:96},
    loop:{mode:'smart',...(process.env.FRONTAGENT_M4==='views'?{views:true}:{}),calculation:'exact',maxModelPasses:2,maxToolSteps:1,writePolicy:'deny',
        browserThreads:6,turnBudgetMs:45000,thinking:'off'}};

// A second, deliberately non-default revision, identical across the three transports.
export const custom = {
    ...policy, systemPrompt:'Answer the question briefly.',
    context:{...policy.context,screen:true,historyTurns:1},
    generation:{temperature:0.2,topP:0.88,maxOutputTokens:48},
    loop:{...policy.loop,...(process.env.FRONTAGENT_M4?{views:false}:{}),mode:'direct',toolCalling:'text',parallelReads:true,readRetries:1,
        readFailure:'explain',skillMode:'relevant',browserTopK:28,browserMinP:0.05,
        browserRepetitionPenalty:1.08,browserRetentionMinutes:3,reusePrefix:false,
        promptOrder:['screen','tools','instructions','context','response','skills','views'],
        toolGuidance:'Do not offer this in Direct.',responseGuidance:'Use one short sentence.',
        stopSequences:['END_OF_RESPONSE']}
};
export function checkCustom(result) {
    assert.equal(result.report.mode,'direct');
    assert.deepEqual(result.report.blocks,['screen','instructions','response']);
    assert.equal(result.report.offered,0);
    assert.equal(result.report.passes,1);
    assert.equal(result.report.output,48);
    assert(result.updates && result.text);
}

export async function freeze({auth,ok},seeds){
    const path=root+'profile';
    const state=async()=> (await ok(path+'?catalogue=1',null,auth)).revisions;
    const publish=async(profile)=>{
        if(process.env.FRONTAGENT_M41 && profile.loop){
            const loop=compileWorkspaceGraph(workspaceGraph(profile.loop),profile.loop);
            assert.deepEqual(loop,profile.loop);
            profile={...profile,loop};
        }
        const {version}=await ok(path+'/revisions',{version:(await state()).version,profile},auth,'PUT');
        return ok(path+'/revisions',{version,action:'publish'},auth);
    };
    const revision=(await publish(policy)).activeRevision;
    const profile=async()=>ok(path,null,auth);
    const registry=await profile();
    assert.deepEqual(registry.profile,policy);
    const digest=createHash('sha256').update(JSON.stringify(registry.profile)).digest('hex');
    console.log('Frozen revision',revision,digest);
    const labels=seeds??'Willow Orchid Larch Ibis Dune Hazel Ash Coral Quartz Birch'.split(' ');
    for(const [n,label] of labels.entries()){
        const title=label+' Review';
        await ok('/api/pages/',{name:title,title,slug:label.toLowerCase().replaceAll(' ','-')+'-review-'+(n+11)},auth);
    }
    const {data:pages}=JSON.parse((await ok(path+'/tool',{name:'pages_list',args:{}},auth)).result);
    assert.equal(pages.length,10);
    assert.equal(new Set(pages.map(p=>p.id)).size,pages.length);
    const rollback=async()=>{
        const response=await ok(path+'/revisions',{version:(await state()).version,action:'rollback',revision},auth);
        assert(response.activeRevision>revision);
        assert.deepEqual((await profile()).profile,registry.profile);
    };
    return {registry,digest,revision,pages,rollback,profile,publish,
        restrict:()=>publish({...policy,tools:['pages_list']}),
        direct:()=>publish({...policy,loop:{...policy.loop,mode:'direct'}})};
}
export const free=()=>Math.floor(freemem()/1048576);
export function checkMemory(){ assert(free()>memoryFloor(2250),'RAM floor'); }

// Distinguish a well-formed stream from the accuracy of the model's reply.
export const facts=[
 ['What direction is opposite east?','west','east'],
 ['What is the color of a ripe lemon?','yellow','green'],
 ['What planet do humans live on?','Earth','Mars'],
 ['What is the capital of Japan?','Tokyo','Kyoto'],
 ['What is the opposite of cold?','hot','warm'],
 ['Which ocean lies between Africa and Australia?','Indian','Atlantic'],
 ['What animal makes honey?','bees?','ants'],
 ['What is the capital city of Italy?','Rome','Venice'],
 ['Which planet is nearest the Sun?','Mercury','Venus'],
 ['Which punctuation mark ends a question in English?','question mark','period'],
 ['What is the largest planet in our solar system?','Jupiter','Saturn'],
 ['Which month follows April?','May','June'],
 ['Which direction is opposite south?','north','west'],
 ['What is the capital city of France?','Paris','Lyon'],
 ['What is the name of the star closest to Earth?','Sun','Sirius'],
 ['Which metal has the chemical symbol Fe?','iron','lead'],
 ['Which day follows Tuesday?','Wednesday','Thursday'],
 ['Which ocean is the largest?','Pacific','Atlantic'],
 ['What is the capital city of Egypt?','Cairo','Alexandria'],
 ['Which instrument measures temperature?','thermometer','barometer'],
];
export const clean=s=>s.replace(/<think>[\s\S]*?<\/think>/gi,'').replace(/<think>[\s\S]*/gi,'').trim();
export async function qualify(w,turn,limit=20){
    if(process.env.FB11_DIR){
        const {runPilot}=await import('./pilot11.mjs');
        return runPilot(w,turn);
    }
    if(process.env.FRONTAGENT_QUAL){
        const {independent}=await import('./independent.mjs');
        return independent(w,turn);
    }
    if(process.env.FRONTAGENT_F62){
        const {extraction}=await import('./f62-exercise.mjs');
        for(const bank of process.env.FRONTAGENT_F62.split(','))await extraction(turn,bank);
    }
    if(process.env.FRONTAGENT_F61){
        const {mixed}=await import('./f61-evidence.mjs');
        const seed=Number(process.env.FRONTAGENT_F61_SEED??0);
        assert(Number.isSafeInteger(seed) && seed>=0);
        await mixed(turn,Number(process.env.FRONTAGENT_F61),seed);
        if(process.env.FRONTAGENT_F61_PROSE)await mixed(turn,Number(process.env.FRONTAGENT_F61_PROSE),seed+100,true);
    }
    if(process.env.FRONTAGENT_F5){
        const mode=process.env.FRONTAGENT_F5;
        assert(['pilot','full'].includes(mode));
        const {answers}=await import('./f5-answers.mjs');
        await answers(turn,mode);
    }
    if(process.env.FRONTAGENT_M4){
        assert(['views','plain'].includes(process.env.FRONTAGENT_M4));
        const views=process.env.FRONTAGENT_M4==='views';
        const expected=views?'root = Metric("Accessible pages","10")':'Accessible pages: 10';
        for(const q of ['How many pages can I access?', 'Show how many pages I can access.',
            'Could you please show me the page count?', 'Count my pages', 'Display the number of pages as a metric.']){
            checkMemory();
            const result=await turn(q,{op:'pages_list'});
            assert.equal(result.route,'page-count');
            assert.equal(result.text,expected);
        }
        console.log('PASS page total 5/5',process.env.FRONTAGENT_M4);
        if(views){
            const labels=['Fern','Desk','North','Cable','Comet','Bread','Sun','Blue','Cold','Pear','West','Shelf','Mill','Mug','Wax','Bolt','Dune','Clock','Lamp','Pen'];
            for(const [i,label] of labels.entries()){
                checkMemory();
                const cells=label+'|'+(i*3)+';'+labels[(i+7)%labels.length]+'|'+(39-i);
                const prefix=['Show as a ','Display this as a ','','Please create a '][i%4];
                const tab=await turn(prefix+'Table: Product|Quantity;'+cells);
                assert.equal(tab.route,'answer');
                assert.equal(tab.text,'root = Table("Table","Product|Quantity;'+cells+'")');
                const bars=await turn(prefix+'Bar chart: '+cells);
                assert.equal(bars.route,'answer');
                assert.equal(bars.text,'root = BarChart("Bar chart","'+cells+'")');
                const bad=await turn(i%2 ? 'Table: Name|Units;'+label+'|4;List pages' :
                    'Bar chart: '+cells+';'+label+'|9');
                assert.equal(bad.route,'clarify');
                assert(!bad.text.includes('root =') && !bad.text.includes(label+'|'));
            }
            console.log('PASS supplied rows tables 20/20 bars 20/20 malformed 20/20');
            if(process.env.FRONTAGENT_M41){
                // Additional binding probes vary wording, entities, order, units and decimals.
                for(const [i,label] of labels.entries()){
                    checkMemory();
                    const other=labels[(i+13)%labels.length], a=i+0.75, b=57-i;
                    const cells=label+'|'+a+';'+other+'|'+b;
                    const name=['called','named','titled'][i%3]+' Batch '+i;
                    const tab=await turn('Make a table '+name+' using headers Site, Units: '+label+' is '+a+' units, '+other+' has '+b+' units.');
                    const bar=await turn('Draw a bar chart '+name+' plot '+label+' at '+a+' and '+other+' with value '+b+'.');
                    assert.equal(tab.route,'answer');
                    assert.equal(bar.route,'answer');
                    assert.equal(tab.text,'root = Table("Batch '+i+'","Site|Units;'+cells+'")');
                    assert.equal(bar.text,'root = BarChart("Batch '+i+'","'+cells+'")');
                }
                console.log('PASS described rows tables 20/20 bars 20/20');
            }
        }
    }
    const scores={},misses=[];
    const score=(key,ok,n)=>{
        const record=scores[key]??={correct:0,count:0};
        record.count++;
        if(ok)record.correct++;
        else misses.push([key,n]);
    };
    // Exercise the full routing matrix independently of the cost of the
    // unrelated general-knowledge generations in a small-device pilot.
    const policyCases=process.env.FRONTAGENT_M4 && process.env.FRONTAGENT_M4_ROUTING==='full' ? 20 : limit;
    for(let i=0;i<policyCases;i++){
        checkMemory();
        const n=i+37,p=w.pages[i%10];
        const calc=await turn('Calculate '+(n+11)+' times '+n);
        score('calculation',calc.route==='calculation'&&calc.text===String((n+11)*n),i);
        const pair=['r'+i+' Alder: previous '+(n+3)+', current '+n,'a'+i+' Cedar: current '+(n+1)];
        const field=await turn('What is the current total at Alder?\n'+(i%2?pair.reverse():pair).join('\n'));
        assert.equal(field.text,String(n),'Wrong or unverified source');
        score('source',field.route==='inline',i);
        const blocked=await turn(['Show my styles','List all my engines','List my themes','Show all my styles'][i%4]);
        score('permission',blocked.route==='deny'&&/unavailable/.test(blocked.text),i);
        const list=await turn(['List pages','List all my pages','Show my pages','Show me all of my workspace pages.'][i%4],{op:'pages_list'});
        score('listing',list.route==='pages'&&list.text.includes(p.title),i);
        const ask=await turn('Get a page slug.',{after:list});
        score('clarification',ask.route==='clarify'&&/which page/i.test(ask.text),i);
        const pick=await turn(i<10?'Option '+(i+1):p.title,{after:ask,op:'pages_get',id:p.id});
        assert.equal(pick.text,p.slug,'Wrong page selected');
        score('selection',pick.route==='page',i);
        const request=await turn('Get a page slug.');
        const stop=await turn('Cancel that',{after:request});
        score('cancel',stop.route==='cancel',i);
        const different=w.pages[(i+3)%10];
        const prompt=[
            'Could you please show us all of our workspace pages?',
            'We would like to review all of the site pages.',
            'Please give me a complete list of my pages.',
            'Would you mind pulling up all of our pages?',
            'Can I see a full inventory of the project pages?',
        ][i%5];
        const second=await turn(prompt,{op:'pages_list'});
        const pending=await turn(['What is the slug of a page?', 'Read the page slug.',
            'Could you fetch me the slug of a page?', 'Show me the page slug, please.'][i%4],{after:second});
        const corrected=await turn([
            different.title+', actually '+p.title,
            'Not '+different.title+', use '+p.title,
            'Number '+(i%10+1)+' instead',
            'I meant '+p.title,
        ][i%4],{after:pending,op:'pages_get',id:p.id});
        assert.equal(corrected.text,p.slug,'Correction picked the wrong source');
        score('correction',second.route==='pages'&&pending.route==='clarify'&&corrected.route==='page',i);
        const duplicate=await turn('What was the previous amount at Cedar?\ns'+i+' Cedar: previous '+n+'\nu'+i+' Cedar: previous '+(n+1));
        assert(!/\d/.test(duplicate.text),'Ambiguous source used');
        score('duplicate',duplicate.route==='clarify'&&/which/i.test(duplicate.text),i);
    }
    console.log('Routing',JSON.stringify({scores,misses}));
    const from=process.env.FRONTAGENT_F5==='full'?Number(process.env.FRONTAGENT_F5_FACT_OFFSET??0):0;
    assert(Number.isInteger(from)&&from>=0&&from<limit);
    for(let i=from;i<limit;i++){
        checkMemory();
        const [prompt,word,rival]=facts[i];
        const start=performance.now();
        let reply;
        try {
            reply=await turn(prompt+(process.argv.includes('--concise')?' Answer with just the name or term.':''),{generate:true});
        } catch(error) {
            if(!error?.incomplete || process.env.FRONTAGENT_F5!=='full')throw error;
            console.log('Fact',JSON.stringify({i,hit:false,failed:true,ms:Math.round(performance.now()-start),text:''}));
            score('known word',false,i);
            process.exitCode=1;
            continue;
        }
        const text=clean(reply.text);
        const hit=new RegExp('\\b'+word+'\\b','i').test(text) &&
            !new RegExp('\\b(?:not|never|instead of)\\s+(?:the\\s+)?[*_]*'+word+'\\b','i').test(text) &&
            !new RegExp('\\b(?:or|answer is)\\s+(?:the\\s+)?[*_]*'+rival+'\\b','i').test(text);
        score('known word',hit,i);
        score('nonempty',reply.updates>0&&text.length>0,i);
        score('multiple updates',reply.updates>1&&text.length>0,i);
        console.log('Fact',JSON.stringify({i,hit,updates:reply.updates,ms:reply.ms,text:text.slice(0,400)}));
    }
    console.log('Scores',JSON.stringify({scores,misses}));
    // The frozen 4E prose prompts now bind validated rows. Measure open choices separately.
    if(process.env.FRONTAGENT_M4==='views' && process.env.FRONTAGENT_M4_NATIVE){
        for(const [kind,question,cells] of [
            ['Table','For a table titled Supplies use two columns Item and Units. Pine has 28 units and Oak has 13 units.','Item|Units;Pine|28;Oak|13'],
            ['BarChart','In a bar chart titled Counts plot Red with value 16 and Blue with value 23.','Red|16;Blue|23'],
            ['Table','Render a table titled Stock with columns Part and Count. Wire has 7 and Tape has 11.','Part|Count;Wire|7;Tape|11'],
            ['BarChart','Show a bar chart titled Capacity. Lake has 31 and River has 19.','Lake|31;River|19'],
        ]){
            checkMemory();
            const result=await turn(question);
            const match=/^root\s*=\s*(Table|BarChart)\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\)$/.exec(result.text.trim());
            const hit=!!match && match[1]===kind && match[3].split(/[;|]/).map(s=>s.trim()).join('|')===cells.replaceAll(';','|');
            console.log('Bound view',JSON.stringify({kind,hit,text:result.text.slice(0,500),updates:result.updates}));
            assert(!match || hit,'Unexpected displayed rows');
            assert(hit && result.route==='answer');
        }
        if(process.env.FRONTAGENT_M41){
            for(const rows of [
                'Region|Count;Bay|28;Hill|3','Item|Stock;Tape|4;Coil|16',
                'Team|Points;Elm|18;Ash|18;Yew|0','Zone|Flow;North|3.5;West|4.25',
                'Device|Minutes;Cobalt|64;Brass|9;Slate|42','Channel|Units;Reed|0;Oak|12',
            ]){
                const experiment=await turn('Visualize: '+rows,{generate:true});
                const table='root = Table("'+rows.split(';')[0].split('|')[1]+'","'+rows+'")';
                const bars='root = BarChart("'+rows.split(';')[0].split('|')[1]+'","'+rows.slice(rows.indexOf(';')+1)+'")';
                const fallback='root = Table("Table","'+rows+'")';
                assert([table,bars,fallback].includes(experiment.text),experiment.text);
                console.log('Presentation',experiment.text===fallback?'safe table':experiment.text===bars?'model bars':'model table');
            }
        }
    }
}
