// Opt-in probe called by record-localization-staging.mjs --profile, only on disposable databases.
import assert from 'node:assert/strict';
import { PostgrestTranslationJobPersistence } from '../packages/translation/dist/adapters/postgrest.js';
import { createLiveDirectoryQueries } from '../packages/compiler/dist/queries/directory.js';
import { homepageDisplayFields, homepageDisplayLayout } from '../packages/edge-core/dist/localization/surfaces.js';
import { translationUnitId } from '../packages/translation/dist/identity.js';
import { displayTranslationUnit, localizeLiveLayout } from '../packages/backend/dist/api/live-translation.js';
import { translationPersistenceFromSupabase } from '../packages/edge-infra/dist/translation.js';

const clock = () => {
    const {user, system} = process.cpuUsage();
    return {ms: performance.now(), cpu: (user + system) / 1000};
};
const stages = ['sourceSQL', 'directory', 'prepare', 'translationSQL', 'transport', 'validate', 'apply'];
const fields = ['title', 'summary'];
const identity = {connectionId: 'source-stage', collection: 'profile_institution'};
const sourceText = (id, key) => key + ' ' + id;
const approvedText = (id, key) => (key === 'title' ? 'جامعة ' : 'وصف ') + id;
const keys = Array.from({length:12}, (_, i) => i + 1);

export async function profileLocalizedReads({pg, content, directory, scope, seedSource, approve}) {
    // Use an independent table to leave the migration and backfill fixtures intact.
    const config = structuredClone(directory);
    const mapping = config.collections.institution;
    mapping.table = identity.collection;
    mapping.fields.summary = 'summary';
    await content.exec('CREATE TABLE city(id int PRIMARY KEY,visible int); INSERT INTO city VALUES (1,1)');
    for (const db of [pg,content]) {
        await db.exec(`CREATE TABLE profile_institution(
            id int PRIMARY KEY, title text, summary text, path text, city_id int, institution_id int, visible int);
            INSERT INTO profile_institution SELECT i, 'title '||i, 'summary '||i, '/item-'||i||'/', 1, NULL,
                CASE WHEN i=13 THEN 0 ELSE 1 END FROM generate_series(1,13) AS i`);
    }
    // Every localized layout also requests the two shared chrome labels in this fixture.
    const chrome = homepageDisplayFields(homepageDisplayLayout({content:[]}));
    assert.deepEqual(chrome.map(field=>field.path.at(-1)).sort(), ['poweredBy','signOut']);
    const chromeIds = await Promise.all(chrome.map(field=>
        translationUnitId(scope,displayTranslationUnit(field,scope,'page','en').resource)));
    const expectedIds = new Map();
    for (const id of keys) {
        const ids = [];
        for (const key of fields) {
            const unit = await seedSource(key, sourceText(id,key), 1, {...identity,id});
            await approve(unit, 'approved-' + key + id, approvedText(id,key));
            ids.push(unit.unitId);
        }
        expectedIds.set(id,ids);
    }
    const others = [{...scope,tenantId:'other-tenant'}, {...scope,projectId:'other-project'}];
    for (const [i,s] of others.entries()) {
        const foreign = await seedSource('title',sourceText(1,'title'),1,{...identity,s});
        await approve(foreign,'other-'+i,'Other '+i);
    }

    // One serial operation per sample. Mark contiguous intervals rather than timing
    // nested functions and accidentally counting a database call a second time.
    let sample, last, calls, batches, received, tamper, capture;
    function mark(stage) {
        const end = performance.now();
        sample[stage] = (sample[stage] ?? 0) + end - last;
        last = end;
    }
    const adapter = translationPersistenceFromSupabase({
        url:'https://translations.invalid', serviceKey:'fixture-only',
        async fetchImpl(input,init) {
            const request = new Request(input,init);
            assert.equal(new URL(request.url).pathname,'/rest/v1/rpc/translation_read_batch');
            const {p_operation,p_scope,p_input} = await request.json();
            batches.push({p_operation,p_scope,p_input});
            mark('transport');
            const result = await pg.query('SELECT translations.translation_read_batch($1,$2,$3) AS batch',
                [p_operation,p_scope,p_input]);
            mark('translationSQL');
            const rows = result.rows[0].batch;
            if (capture) capture.raw = rows;
            if (tamper) rows[0].snapshot.head.scope = tamper;
            return Response.json(rows);
        }
    });
    // Instrument the disposable adapter instance only. Include request and response
    // encoding/decoding in transport, leaving the key and approval checks in validate.
    const transport = adapter.transport;
    const readCurrent = transport.readCurrent.bind(transport);
    transport.readCurrent = async (...args) => {
        mark('validate');
        const result = await readCurrent(...args);
        mark('transport');
        return result;
    };
    const reader = {
        async readCurrentHeads(...args) {
            mark('prepare');
            const values = await adapter.readCurrentHeads(...args);
            mark('validate');
            received = values.size;
            return values;
        }
    };

    function queryFor({store,locale}, owner = scope) {
        const joined = store === 'joined';
        const database = joined ? pg : content;
        const plan = {...identity,...owner,locale,keys:['id'],fields:fields.map(name=>({name,mode:'localized',kind:'text'}))};
        return createLiveDirectoryQueries(config, owner.tenantId, 'postgres', async(sql,params)=>{
            calls++;
            mark('directory');
            const result = await database.query(sql,params);
            mark('sourceSQL');
            return result.rows;
        }, ()=>undefined, joined && locale === 'ar' ? role=>role==='institution' ? plan : undefined : undefined);
    }

    async function run(test, owner=scope, principal=owner.tenantId) {
        const {mode,locale,store} = test;
        const query = test.registry ?? queryFor(test,owner);
        calls=0; batches=[]; received=0; sample={};
        const list = mode === 'list';
        const params = list ? {withTotal:true,limit:12} : {path:'/item-1/'};
        const start = last = performance.now();
        const result = await query['directory.institution.'+mode].execute(params,{tenant:principal});
        mark('directory');
        const rows = list ? result[0].rows : result;
        let output;
        if (store === 'split') {
            const layout = {content:rows.flatMap(row=>['title','summary','title'].map((key,i)=>({
                id:'field-'+row.id+'-'+i,type:'Heading',props:{text:row[key],
                    translationRecord:{...identity,key:[{column:'id',value:row.id}]},
                    translationSources:{text:key}}
            })))};
            // The fixture builds display nodes outside the measured localization interval.
            mark('fixture');
            output = await localizeLiveLayout(layout,{scope:owner,pageId:'page',sourceLocale:'en',locale,reader,
                recordTranslation:()=> 'retain'});
            mark(locale==='en' ? 'prepare' : 'apply');
            if (capture) Object.assign(capture,{layout,output});
        }
        sample.total = last - start - (sample.fixture ?? 0);
        delete sample.fixture;
        assert.equal(calls,1);
        assert.equal(batches.length,Number(locale==='ar' && store==='split'));
        assert.equal(rows.length,list?12:1);
        if(list) assert.equal(result[0].total,12);
        assert.deepEqual(rows.map(r=>r.id).sort((a,b)=>a-b),list?keys:[1]);
        if(batches.length) {
            const [{p_operation,p_scope,p_input}] = batches;
            assert.equal(p_operation,'read-current-many');
            assert.equal(p_input.locale,locale);
            assert.deepEqual(p_scope,owner);
            assert.equal(p_input.unitIds.length,rows.length*2+chromeIds.length);
            if(owner === scope) assert.deepEqual([...p_input.unitIds].sort(),rows.flatMap(r=>expectedIds.get(r.id)).concat(chromeIds).sort());
        }
        const data = rows.map((r,i)=>{
            if(!output)return r;
            const [title,summary,repeat] = output.content.slice(i*3,i*3+3).map(n=>n.props.text);
            assert.equal(title,repeat);
            return {...r,title,summary};
        });
        return {sample,data,received};
    }

    const cases = ['joined','split'].flatMap(store=>['en','ar'].flatMap(locale=>
        ['detail','list'].map(mode=>({store,locale,mode}))));
    for (const test of cases) test.registry = queryFor(test);
    const warmup = 8, rounds = 64;
    const samples = new Map(cases.map(t=>[t,[]]));
    for(let i=0;i<warmup+rounds;i++){
        // Rotate first position, then reverse the order on the next block.
        const offset=i%cases.length;
        const order=cases.slice(offset).concat(cases.slice(0,offset));
        if(Math.floor(i/cases.length)%2) order.reverse();
        for(const test of order){
            const {sample,data,received} = await run(test);
            const label = test.locale==='en'?sourceText:approvedText;
            for(const row of data) {
                assert.equal(row.originalPath,'/item-'+row.id+'/');
                for(const key of fields)assert.equal(row[key],label(row.id,key));
            }
            if(test.store==='split' && test.locale==='ar')assert.equal(received,2*data.length);
            if(i>=warmup)samples.get(test).push(sample);
        }
    }
    const report = [];
    for (const [test,rows] of samples) {
        const {mode,locale,store} = test;
        const metrics = {};
        for (const stage of [...stages,'total']) {
            if(!Object.hasOwn(rows[0],stage))continue;
            const values = rows.map(row=>row[stage]).sort((a,b)=>a-b);
            metrics[stage] = [values.reduce((s,v)=>s+v,0)/values.length,values[Math.ceil(.95*values.length)-1]]
                .map(v=>+v.toFixed(4));
        }
        report.push({store,mode,locale,metrics});
    }

    // Windows process CPU counters advance in coarse ticks. Measure long blocks
    // outside the database trial, never subtract per-request CPU timestamps.
    // Replay only the decoded fixture response through the real validator and
    // localizer. No transport, SQL, rendering or fixture construction is timed.
    const replay = [];
    const iterations = 4096;
    for (const test of cases.filter(t=>t.store==='split' && t.locale==='ar')) {
        capture = {};
        await run(test);
        const {layout,raw,output} = capture;
        capture = undefined;
        const replayAdapter = new PostgrestTranslationJobPersistence({
            async readCurrent(){return raw;},
            async call(){throw Error('unexpected compatibility read');},
        });
        const localize = () => localizeLiveLayout(layout, {
            scope,pageId:'page',sourceLocale:'en',locale:'ar',reader:replayAdapter,recordTranslation:()=> 'retain'
        });
        assert.deepEqual(await localize(), output);
        const {unitIds} = batches[0].p_input;
        const validate = () => replayAdapter.readCurrentHeads(scope,unitIds,'ar');
        assert.equal((await validate()).size,raw.length);
        for (const [stage,fn] of [['validate',validate],['localize',localize]]) {
            for(let i=0;i<128;i++)await fn();
            const start = clock();
            for(let i=0;i<iterations;i++)await fn();
            const end = clock();
            replay.push({mode:test.mode,stage,iterations,cpuMs:(end.cpu-start.cpu)/iterations,wallMs:(end.ms-start.ms)/iterations});
        }
        assert.deepEqual(await localize(), output);
    }

    // Reuse the same compiled registries after every edit. No page publication.
    const check = async (expectedSource,expectedApproval) => {
        for(const test of cases) {
            const {data,received} = await run(test);
            const row=data.find(row=>row.id===1);
            assert.equal(row.title,test.locale==='ar' ? expectedApproval ?? expectedSource : expectedSource);
            assert.equal(row.summary,(test.locale==='ar'?approvedText:sourceText)(1,'summary'));
            if(test.store==='split' && test.locale==='ar')assert.equal(received,2*data.length-Number(!expectedApproval));
        }
    };
    for(const store of ['joined','split']){
        const test={store,locale:'ar',mode:'detail'};
        await assert.rejects(run(test,scope,'wrong-tenant'),/principal_context_required/);
        assert.equal(calls,0);
        assert.equal(batches.length,0);
        for(const [i,other] of others.entries()){
            const {data:[row]}=await run(test,other);
            assert.equal(row.title,'Other '+i);
            assert.equal(row.summary,sourceText(1,'summary'));
            if(store==='split'){
                tamper=other;
                await assert.rejects(run(test),/translation_rpc_scope_mismatch/);
                tamper=undefined;
            }
        }
    }
    for(const db of [pg,content])await db.query("UPDATE profile_institution SET title='Edited' WHERE id=1");
    const edited=await seedSource('title','Edited',2,{...identity,prior:2});
    await check('Edited',approvedText(1,'title'));
    await approve(edited,'replacement','نص جديد',3,'approved-title1');
    await check('Edited','نص جديد');
    const revoked=await pg.query("DELETE FROM translations.heads WHERE tenant_id=$1 AND project_id=$2 AND unit_id=$3 AND locale='ar' RETURNING unit_id",
        [scope.tenantId,scope.projectId,edited.unitId]);
    assert.equal(revoked.rows.length,1);
    await check('Edited',null);
    const history=await pg.query('SELECT count(*)::int AS n FROM translations.revisions WHERE tenant_id=$1 AND project_id=$2 AND unit_id=$3',
        [scope.tenantId,scope.projectId,edited.unitId]);
    assert.equal(history.rows[0].n,2);
    console.log('Localized read controls passed: source edits, replacement, scoped revocation, history, isolated approval scopes, invalid principal, batch IDs');
    console.log(JSON.stringify({node:process.version,warmup,rounds,units:'wall ms [mean,p95]',report,replay}));
}
