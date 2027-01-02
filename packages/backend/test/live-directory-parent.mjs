import assert from 'node:assert/strict';
import {PGlite} from '../../frontagent/node_modules/@electric-sql/pglite/dist/index.js';
import {emptyDirectoryConfiguration, directoryReadPlan, resolveDirectoryReads} from '@frontbase/edge-core/directory/configuration';
import {createLiveDirectoryQueries} from '@frontbase/compiler/queries/directory';
import {liveQueryBatch} from '../dist/api/live-query-batch.js';
import {liveLayoutReader} from '../dist/api/live-layout-reader.js';
import {resolveLiveLayoutPage} from '../dist/api/live-layout-runtime.js';
import {servingWork} from '../dist/api/live-serving-work.js';

const bindings=['program.detail','institution.detail','program.list'].map((kind,i)=>({id:String(i),binding:{queryId:'directory.'+kind}}));
const plan=directoryReadPlan(bindings);
assert.equal(plan.parent,1);
assert.equal(plan.hasLists,true);
assert.deepEqual(resolveDirectoryReads(bindings),plan);
assert.throws(()=>resolveDirectoryReads(bindings,{...plan,parent:0}),/invalid_directory_reads/);
const config=emptyDirectoryConfiguration();
config.site={name:'Live site',origin:'https://live.example',locale:'en'};
config.datasourceId='source';
for(const [role,table] of [['city','cities'],['institution','institutions'],['program','programs']]){
    const mapping=config.collections[role];
    mapping.table=table;
    mapping.scope={field:'country',value:22};
    Object.assign(mapping.fields,{id:'id',title:'title',...(role==='city'?{}:{originalPath:'path'})});
}
config.collections.institution.fields.cityId='city_id';
config.collections.program.fields.institutionId='institution_id';
const db=new PGlite();
try {
    await db.exec(`
        CREATE TABLE cities(id integer,title text,country integer);
        CREATE TABLE institutions(id integer,title text,path text,city_id integer,country integer);
        CREATE TABLE programs(id integer,title text,path text,institution_id integer,country integer);
        INSERT INTO cities VALUES (1,'City',22);
        INSERT INTO institutions VALUES (1,'First','/first/',1,22),(2,'Hidden','/second/',1,9);
        INSERT INTO programs VALUES (1,'Program','/program/',1,22),(2,'Other','/other/',2,22);
    `);
    const tenant='one';
    async function run(linked,{path='/program/',blocked=99,batch=true,stat}={}){
        const work=servingWork();
        const runner={dialect:'postgres',query:async(sql,params)=>{
            const start=performance.now();
            const {rows}=await db.query(sql,params);
            if(stat){
                stat.ms+=performance.now()-start;
                stat.sqlBytes+=Buffer.byteLength(sql)+Buffer.byteLength(JSON.stringify(params??[]));
                stat.rowBytes+=Buffer.byteLength(JSON.stringify(rows));
            }
            return rows;
        }};
        const view=(role,alias)=>role==='institution'?{sql:alias+'.id <> $1',params:[blocked]}:undefined;
        const queries=createLiveDirectoryQueries(config,tenant,'postgres',liveQueryBatch(runner,work),view,undefined,linked);
        const program=queries['directory.program.detail'],parent=queries['directory.institution.detail'];
        await assert.rejects(()=>program.execute({path},{tenant:'other'}),/principal_context_required/);
        const [rows]=await Promise.all([program.execute({path},{tenant}),batch&&parent.execute({path},{tenant})]);
        const id=rows[0]?.institutionId;
        const parents=id?await parent.execute({id},{tenant}):[];
        if(id)await assert.rejects(()=>parent.execute({id},{tenant:'other'}),/principal_context_required/);
        assert.ok(!rows.some(r=>'__fb_parent' in r));
        return {result:{rows,parents},statements:work.directoryStatements};
    }
    for(const batch of [true,false]){
        const baseline=await run(false,{batch}),linked=await run(true,{batch});
        assert.deepEqual(linked.result,baseline.result);
        assert.equal(linked.result.parents[0].title,'First');
        assert.equal(baseline.statements,2);
        assert.equal(linked.statements,1);
    }
    if(process.argv.includes('--benchmark')){
        // Measure the local cost of the extra nesting separately from network savings.
        await db.exec(`
            INSERT INTO institutions SELECT i,'Campus '||i,'/campus/'||i||'/',1,22 FROM generate_series(3,1002) i;
            INSERT INTO programs SELECT i,'Course '||i,'/course/'||i||'/',3+(i%1000),22 FROM generate_series(3,10002) i;
            CREATE INDEX ON institutions (id);
            CREATE INDEX ON institutions (path);
            CREATE INDEX ON programs (path);
            ANALYZE institutions;
            ANALYZE programs;
        `);
        const samples=[[],[]];
        for(let i=0;i<45;i++){
            const pair=[];
            for(const index of i%2?[1,0]:[0,1]){
                const stat={ms:0,sqlBytes:0,rowBytes:0};
                const {result,statements}=await run(!!index,{stat});
                pair[index]=result;
                assert.equal(statements,2-index);
                if(i>=5)samples[index].push(stat);
            }
            assert.deepEqual(pair[0],pair[1]);
        }
        for(const [index,rows] of samples.entries()){
            const ms=rows.map(r=>r.ms).sort((a,b)=>a-b);
            console.log(JSON.stringify({linked:!!index,n:rows.length,medianMs:(ms[19]+ms[20])/2,
                p95Ms:ms[37],sqlAndParamsBytes:rows[0].sqlBytes,resultBytes:rows[0].rowBytes}));
        }
    }
    // Route the actual Supabase adapter's parameterized SQL into disposable
    // PostgreSQL. No external credential or live provider is involved.
    const block=role=>({id:role,type:'Container',props:{directoryQuery:{version:1,
        queryId:'directory.'+role+'.detail',params:{path:'/sample/'}}},children:[]});
    const page={pageId:'00000000-0000-4000-8000-000000000002',role:'program',title:'Program',description:'',
        layout:{root:{siteConfiguration:{version:1,role:'program'}},content:[block('program'),block('institution')]}};
    const publication=Object.freeze({configuration:{...config,detailViews:{institution:'campus'}},
        templates:[page],staticPages:[],locales:['en','ar'],redirects:[]});
    let revoked=false,sqlCalls=0;
    async function render(){
        const work=servingWork();
        let releaseView;
        const wait=new Promise(resolve=>{releaseView=resolve;});
        const state={dialect:'sqlite',query:async(sql,params)=>{
            assert.equal(params[0],tenant);
            assert.ok(params.includes('translation_storage:v1'));
            releaseView();
            return [];
        }};
        const host={syncFor:()=>({
            getDatasource:async id=>({id,kind:'supabase',config:{url:'https://example.test',serviceKey:'fixture'}}),
            getView:async()=>{
                await wait;
                return revoked?null:{datasource_id:'source',target_table:'institutions',filters:[]};
            },
        }),externalFetch:async(input,init)=>{
            sqlCalls++;
            const req=new Request(input,init);
            assert.equal(new URL(req.url).pathname,'/rest/v1/rpc/execute_query');
            const {query_sql}=await req.json();
            return Response.json([{result:(await db.query(query_sql)).rows}]);
        }};
        const reader=await liveLayoutReader(host,tenant,publication,undefined,undefined,{db:state,locale:'ar'},work);
        try {
            const resolved=await resolveLiveLayoutPage(publication,'version',tenant,state,
                new Request('https://live.example/program/'),reader,'ar');
            assert.equal(work.settingsBatches,1);
            return [resolved?.relatedInstitution?.title,work.directoryStatements];
        } finally { await reader.close(); }
    }
    assert.deepEqual(await render(),['First',2]);
    assert.deepEqual(await render(),['First',1]);
    revoked=true;
    await assert.rejects(()=>render(),/detail_view_mismatch/);
    assert.equal(sqlCalls,3,'revocation prevents any record query');
    revoked=false;
    await db.exec("UPDATE institutions SET title='جديد' WHERE id=1");
    assert.equal((await run(true)).result.parents[0].title,'جديد');
    assert.deepEqual(await render(),['جديد',1]);
    for(const opts of [{path:'/other/'},{path:'/missing/'},{blocked:1}]){
        assert.deepEqual(await run(true,opts),await run(false,opts));
        assert.deepEqual((await run(true,opts)).result.rows,[]);
    }
    await db.exec("INSERT INTO institutions VALUES (1,'Duplicate','/duplicate/',1,22)");
    for(const enabled of [true,false])await assert.rejects(()=>run(enabled),/directory_path_ambiguous/);
    await db.exec("DELETE FROM institutions WHERE id=1");
    assert.deepEqual((await run(true)).result,{rows:[],parents:[]});
    console.log('PostgreSQL route and parent parity passed, 2 -> 1 statements with and without route batching');
} finally { await db.close(); }
