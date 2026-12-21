import assert from 'node:assert/strict';
import {relevantEntries} from '../../../packages/agent/dist/control-plane/index.js';
// Synthetic English fixtures. Each bank has different subjects, component choices and requests.
// Each row describes a record, a retrieval paraphrase, a tool, a skill and a component.
const pilot=[
 ['Orchard inspections','orchard checks','Inspect fruit trees','Apple harvest guide','Gallery','photo gallery'],
 ['Beacon maintenance','beacon repairs','Read beacon battery','Lighthouse upkeep','Accordion','collapsible accordion'],
 ['Canvas shipments','canvas shipping','Track fabric parcels','Canvas packing checklist','Button','action button'],
 ['Fleet mileage','fleet distances','Look up van odometer','Vehicle mileage rules','DataTable','tabular data with columns'],
 ['Marble inventory','marble stock','Count marble slabs','Stone care instructions','Chart','line chart'],
 ['Bridge repairs','bridge restoration','Read bridge inspections','Bridge restoration steps','FAQ','frequently asked questions'],
 ['Bakery orders','bakery purchases','Find bread orders','Pastry order policy','Progress','progress bar'],
 ['Library returns','returning library books','List overdue books','Book return guide','Tabs','tabbed content'],
 ['Park permits','city park permit','Get permit expiry','Park access rules','Card','a card layout'],
 ['Studio bookings','reserved studio space','Check available studios','Studio booking policy','Pricing','pricing plans']
];
const fresh=[
 ['Equipment checkout','borrowed equipment','List equipment loans','Equipment return policy','Heading','section heading'],
 ['Rain gauges','rainfall readings','Read precipitation totals','Rain collector setup','Image','single image'],
 ['Textile samples','fabric samples','Find dye swatches','Textile testing protocol','Avatar','profile avatar'],
 ['Seed bank','seed storage','Count seed packets','Seed preservation guide','Badge','small status badge'],
 ['Museum exhibits','museum displays','List exhibit rooms','Exhibit installation rules','Grid','grid layout'],
 ['Solar production','solar energy output','Get solar wattage','Solar panel troubleshooting','Form','data entry form'],
 ['Warehouse receipts','warehouse receiving','Read incoming deliveries','Warehouse intake procedure','Separator','visual separator'],
 ['Train timetable','train schedules','Get train departure','Railway scheduling guide','Link','clickable link'],
 ['Music licences','music licensing','List licensed soundtracks','Audio licensing policy','Icon','a small icon'],
 ['Workshop safety','safe workshops','Find safety incidents','Workshop safety checklist','Container','layout container'],
 ['Ice rink rental','ice skating rink hire','Find skating reservations','Rink hire regulations','Row','horizontal row'],
 ['Coral surveys','coral reef surveying','Read reef samples','Marine survey procedure','Column','vertical column'],
 ['Instrument tuning','tuning instruments','Check pitch readings','Piano tuning method','Text','paragraph text'],
 ['Courier shifts','courier work schedule','List courier hours','Courier shift instructions','Embed','embed external content'],
 ['Foundry capacity','foundry production limits','Read furnace capacity','Foundry equipment limits','Repeater','repeat a list of records'],
 ['Battery disposal','battery recycling','Find battery collection points','Recycling instructions','Hero','hero banner'],
 ['Bicycle storage','bike storage','Get bicycle locker status','Bike rack guide','CTA','call to action'],
 ['Transit fares','transit ticket prices','Read bus fares','Ticket pricing rules','Features','product feature list'],
 ['Orchestra auditions','orchestra tryouts','Find musician applications','Audition instructions','LogoCloud','collection of company logos'],
 ['Water quality','water purity','Get water sample results','Drinking water standards','KPICard','key performance indicator card']
];


// Keep these alternatives separate from the cases that motivated descriptor changes.
const alternateComponents=[
    ['Hero','landing page hero with a headline'],
    ['Form','submit answers with a form'],
    ['Repeater','repeat the same template for each record'],
    ['CTA','call to action banner'],
    ['FAQ','FAQ for common questions'],
    ['Accordion','collapsible content sections'],
    ['Gallery','responsive video gallery'],
    ['DataTable','display data in table rows and columns'],
    ['Avatar','user avatar picture'],
    ['Image','an image display'],
    ['Text','plain text content'],
    ['Link','a navigation link'],
    ['Badge','a status badge'],
    ['Button','interactive button'],
    ['Tabs','split the content into tabs'],
    ['Chart','plot a bar chart'],
    ['Progress','progress indicator'],
    ['Embed','embed an iframe'],
    ['InfoList','read only record display'],
    ['Separator','visual separator between sections']
];

export async function exercise(page,stage,model){
    if (stage==='lifecycle') return lifecycle(page,model);
    assert(['pilot','fresh','components'].includes(stage));
    const cases=stage==='pilot'?pilot:fresh;
    const data=cases.map(([title,hint,tool,skill,component,prompt],i)=>({
        title,hint,component,prompt,id:'entry-'+i,slug:title.toLowerCase().replaceAll(' ','-'),
        tool:{name:tool.toLowerCase().replaceAll(' ','_'),description:tool+' in this workspace',write:false,label:tool},
        skill:{name:skill,id:'guide-'+i,description:skill+' for the team'}
    }));
    const tools=data.map(x=>x.tool),skills=data.map(x=>x.skill);
    const settings={profile:{name:'Bench',systemPrompt:'Be concise.',tools:tools.map(t=>t.name),skills:skills.map(s=>s.id)},tools,skills};
    const queries=[];
    for(const [i,x] of data.entries()){
        const ask=stage==='pilot';
        queries.push(['tool',(ask?'Please ':'Could you ')+x.tool.label.toLowerCase()+'?',x.tool.name],
            ['skill',(ask?'Help with ':'Explain our ')+x.skill.name.toLowerCase(),x.skill.name],
            ['page',(ask?'Open ':'Show me the ')+x.hint+' page',x.id],
            ['view',(ask?'Find ':'Bring up the saved ')+x.hint+' view','agent-view:'+x.id],
            ['note',(ask?'What is the label for ':'Which code was assigned to ')+x.hint+'?',x.id],
            ['component',x.prompt,x.component],
            ['mixed','Find the saved '+(i%2?'view':'page')+' named "'+x.title+'"',i%2?'agent-view:'+x.id:x.id],
            ['absent','Find the saved page named "'+x.title+' archive 2099"',null]);
    }
    if(stage==='components'){
        queries.length=0;
        for (const [component,prompt] of [...pilot,...fresh].map(row=>row.slice(-2)))
            queries.push(['component',prompt,component]);
        for (const [component,prompt] of alternateComponents)
            queries.push(['alternate',prompt,component]);
    }
    let wrongHosted=0;
    for(const [type,rows] of [['tool',tools],['skill',skills]]){
        if(stage==='components') break;
        const wrong=queries.filter(([t])=>t===type).filter(([,q,key])=>relevantEntries(q,rows)[0]?.name!==key);
        wrongHosted+=wrong.filter(([,q])=>relevantEntries(q,rows).length).length;
        console.log('Hosted keywords',type,rows.length-wrong.length,'/',rows.length,JSON.stringify(wrong));
    }
    await page.evaluate(async({data,settings})=>{
        const db=window.discoveryDb=await window.openDiscovery();
        await db.putLocal('builder:pages:v1',{pages:data.map(({id,title,slug})=>({id,title,slug}))});
        for (const {id,title} of data){
            await db.putLocal('agent-view:'+id,{title});
            await db.put('memory',id,{text:title+' was assigned the label code '+id.toUpperCase()+'.'});
        }
        await db.putLocal('workspace-profile',settings);
        const raw=db.vectors.bind(db),write=db.indexVectors.bind(db);
        const saved=new Map();
        const lab=window.f3={saved,write,stats:{},settings};
        db.vectors=async keys=>{
            const result=await raw(keys);
            lab.stats.read+=keys.length;
            lab.stats.hits+=Object.keys(result).length;
            return result;
        };
        // Freeze each stage. The real store supplies every read. Delay only writes
        // until the next stage so every question sees the same index coverage.
        db.indexVectors=async entries=>{for(const e of entries)saved.set(e.digest,e);};
    },{data,settings});
    const rows=[];
    for(const fill of [0,50,100]){
        const result=await page.evaluate(async({queries,fill})=>{
            const db=window.discoveryDb,lab=window.f3;
            const {disposeMiniLM}=await window.loadEncoder();
            const {discoverReferences,searchWorkspace}=await window.loadDiscovery();
            disposeMiniLM();
            const entries=[...lab.saved.values()];
            if(fill)await lab.write(entries.filter((_,i)=>fill===100||i%2===0));
            const results=[];
            const labels={page:'Saved pages',view:'Saved views',note:'Notes',component:'Components',alternate:'Components'};
            for(const [type,q,expected] of queries){
                const start=performance.now();
                const stats=lab.stats={hits:0,read:0};
                const refs=type in labels?[labels[type]]:['Saved pages','Saved views','Notes'];
                const picks=['tool','skill'].includes(type)
                    ?await searchWorkspace(db,q,'Tools and skills',true,lab.settings)
                    :await discoverReferences(db,q,refs,true,AbortSignal.timeout(12000));
                const top=picks[0];
                const actual=top?.category==='Skill'||top?.category==='Tool'?top.name:top?.localKey??top?.name??null;
                results.push({type,fill,q,expected,actual,ms:Math.round(performance.now()-start),...stats});
            }
            return results;
        },{queries,fill});
        rows.push(...result);
        const groups=Object.groupBy(result,r=>r.type);
        for(const [category,batch] of Object.entries(groups)){
            const failed=batch.filter(row=>row.actual!==row.expected);
            const times=batch.map(r=>r.ms).sort((a,b)=>a-b);
            console.log('F3',JSON.stringify({stage,fill,category,n:batch.length,correct:batch.length-failed.length,
                wrong:failed.filter(r=>r.actual!==null).length,median:times[Math.floor((times.length-1)/2)],max:times.at(-1),
                hits:batch.reduce((n,r)=>n+r.hits,0),read:batch.reduce((n,r)=>n+r.read,0)}));
            for(const row of failed)console.log('Miss',JSON.stringify(row));
        }
    }
    for (const row of rows) {
        if (['tool','skill','component','alternate'].includes(row.type)) {
            assert(row.read>0 && row.hits===row.read*row.fill/100, 'Unexpected cache coverage for '+row.type);
        } else assert.equal(row.read,0,'Private text must never touch catalog vectors');
    }
    assert.equal(wrongHosted,0,'Incorrect hosted keyword selection');
    const wrong=rows.filter(r=>r.actual!==null&&r.expected!==r.actual);
    console.log('Selected wrong source',wrong.length);
    assert.equal(wrong.length,0,'Review incorrect selections before proceeding');
}

// Probe the real store, worker, grants and serialized browser request.
// A recording session stops at the decoder boundary. It never invokes a tool.
async function lifecycle(page,model) {
    const results=await page.evaluate(async({model,cases})=>{
        const db=await window.openDiscovery();
        const {searchWorkspace,currentPicks,discoverReferences}=await window.loadDiscovery();
        const {disposeMiniLM}=await window.loadEncoder();
        const get=db.vectors.bind(db);
        let hits=0,reads=0;
        db.vectors=async keys=>{
            const vectors=await get(keys);
            hits+=Object.keys(vectors).length;
            reads+=keys.length;
            return vectors;
        };
        const records=[];
        const check=(key,ok)=>records.push({key,ok:!!ok});
        const search=async(profile,query,getLatest)=>{
            hits=reads=0;
            return searchWorkspace(db,query,'Tools and skills',true,profile,undefined,getLatest);
        };
        const first=cases.map(([, ,label])=>({label,name:label.toLowerCase().replaceAll(' ','_'),write:false,description:label}));
        const guides=cases.map(([, , ,label],i)=>({name:label,id:'id-'+i,description:label+' workflow'}));
        const profile={name:'Discovery',systemPrompt:'Use reliable sources.',tools:first.map(t=>t.name),
            skills:guides.map(s=>s.id),loop:{mode:'smart',skillMode:'relevant'}};
        const original={profile,tools:first,skills:guides,routingTag:'one',defaultPrompt:''};
        await search(original,first[0].label);
        disposeMiniLM();
        for (const [i,[title,,label,skill]] of cases.entries()) {
            const changed={...original,tools:first.map((t,j)=>j===i?{...t,description:'Updated '+label}:t).reverse(),
                skills:guides.map((s,j)=>j===i?{...s,description:'Updated '+skill}:s).reverse()};
            const selected=await search(original,label);
            check('warm',hits===reads && reads===cases.length*2);
            const before=selected.find(s=>s.localKey===first[i].name);
            check('original',before && selected[0]===before);
            const refreshed=await search(changed,label);
            check('edit and reorder',hits===reads-2 && reads===cases.length*2 &&
                refreshed.some(s=>s.localKey===first[i].name && s.description==='Updated '+label));
            const provider={...original,routingTag:'two'};
            check('revision switch',!(await currentPicks(db,selected,undefined,provider)).length);
            const denied={...original,profile:{...profile,tools:[],skills:[]}};
            check('revoke during ranking',!(await search(original,label,async()=>denied)).length);
            check('edit before use',before && !(await currentPicks(db,[before],undefined,changed)).length);

            const view='agent-view:fixture-'+i;
            await db.putLocal(view,{title});
            const find=()=>discoverReferences(db,'Find saved view named "'+title+'"',['Saved views','Notes'],true,AbortSignal.timeout(5000));
            const pick=await find();
            check('view',pick.length===1 && pick[0].localKey===view);
            await db.putLocal(view+'-copy',{title:title.toUpperCase()});
            check('duplicate',!(await find()).length && !(await currentPicks(db,pick)).length);
            await db.removeLocal(view+'-copy');
            await db.removeLocal(view);
            check('deleted view',!(await currentPicks(db,pick)).length && !(await find()).length);

            // Exercise generated tool schemas and skill instructions under a
            // narrowed grant. Unpublished entries remain in the provider catalog.
            const request={...original,profile:{...profile,tools:[first[i].name],skills:[guides[i].id]}};
            let payload;
            const session={close(){},async generate(_engine,_messages,_ctx,_url,_signal,_status,send,_id,completion){
                payload=completion;
                send(JSON.stringify({id:'probe',model,created:1,object:'chat.completion.chunk',
                    choices:[{index:0,delta:{content:'Done'},finish_reason:'stop'}]}));
            }};
            await window.device.generateOnDevice(session,[{role:'user',content:label+' using '+skill}],4096,false,
                AbortSignal.timeout(15000),()=>{},()=>{},'wllama',false,request,model,true);
            const names=payload?.tools?.map(t=>t.function.name)??[];
            const text=JSON.stringify(payload?.messages??[]);
            check('allowed tool offered',names.length===1 && names[0]===first[i].name);
            check('allowed skill included',text.includes(guides[i].description));
            check('no unrelated grant',payload && !names.some(name=>name!==first[i].name) &&
                !guides.some((s,j)=>j!==i && text.includes(s.description)));
        }
        disposeMiniLM();
        return records;
    },{model,cases:fresh});
    for(const [group,checks] of Object.entries(Object.groupBy(results,r=>r.key)))
        console.log('Lifecycle',group,checks.filter(r=>r.ok).length,'/',checks.length);
    assert.deepEqual(results.filter(r=>!r.ok),[]);
}
