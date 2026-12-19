import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PGlite } from '../packages/frontagent/node_modules/@electric-sql/pglite/dist/index.js';
import { emptyDirectoryConfiguration } from '../packages/edge-core/dist/directory/configuration.js';
import { createLiveDirectoryQueries } from '../packages/compiler/dist/queries/directory.js';
import { readLocalizedSavedView } from '../packages/backend/dist/api/localized-saved-view.js';
import { recordLocalizationLegacy } from '../packages/backend/dist/api/record-localization-policy.js';
import { supabaseRunner } from '../packages/edge-infra/dist/providers/runners.js';
import { messageSourceFingerprint, translationContextFingerprint, translationUnitId } from '../packages/translation/dist/identity.js';

const pg=await PGlite.create();
const install=async name=>pg.exec(await readFile(new URL('../packages/translation/sql/'+name,import.meta.url),'utf8'));
const scope={tenantId:'stage',projectId:'translations-stage'};
const policy={
    revision:1,joinedProjectId:scope.projectId,keys:['id'],
    columns:[
        {name:'id',type:'integer',primary_key:true,nullable:false},
        {name:'title',type:'text',primary_key:false,nullable:false},
        {name:'fee',type:'numeric',primary_key:false,nullable:true},
        {name:'opens',type:'date',primary_key:false,nullable:true},
        {name:'featured',type:'boolean',primary_key:false,nullable:true},
        {name:'internal_note',type:'text',primary_key:false,nullable:true},
        {name:'visible',type:'boolean',primary_key:false,nullable:false},
    ],
    fields:[{name:'title',kind:'text',mode:'localized'},{name:'fee',kind:'number',mode:'localized'},
        {name:'opens',kind:'date',mode:'localized'},{name:'featured',kind:'boolean',mode:'localized'}],
};
let reads=0,requests=0;
const db=supabaseRunner({url:'https://record-staging.invalid',serviceKey:'fixture-only',
    async fetchImpl(input,init){
        const request=new Request(input,init);
        assert.equal(new URL(request.url).pathname,'/rest/v1/rpc/execute_query');
        assert.equal(request.method,'POST');
        requests++;
        const {query_sql,query_params}=await request.json();
        assert.deepEqual(query_params,[]);
        try {
            const rows=await pg.transaction(async tx=>{
                await tx.exec('SET LOCAL ROLE service_role');
                reads++;
                return (await tx.query(query_sql)).rows;
            });
            return Response.json([{result:rows}]);
        }catch(error){
            return Response.json({code:error.code??'staging_sql_error',message:error.message},{status:400});
        }
    }});
const once=async fn=>{
    reads=0;requests=0;
    const value=await fn();
    assert.equal(reads,1,'one data statement');
    assert.equal(requests,1,'one provider request');
    return value;
};
const {tenantId,projectId}=scope;
const base={tenantId,projectId,connectionId:'source-stage',collection:'institution',locale:'ar',keys:['id'],fields:policy.fields};
const view={datasourceId:base.connectionId,schema:'public',table:'institution'};
const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const rpc=async(operation,data,s=scope)=> (await pg.query('SELECT translations.translation_request($1,$2,$3) AS result',[operation,s,data])).rows[0].result;
async function seedSource(field, text, number=1, {id=1,connectionId=base.connectionId,collection='institution',s=scope,prior=0}={}) {
    const unit={version:1,scope:s,sourceLocale:'en',format:'plain',text,placeholders:[],segmenterVersion:1,
        resource:{kind:'record',connectionId,collection,key:[{column:'id',value:id}],propertyPath:[field]}};
    const unitId=await translationUnitId(s,unit.resource);
    const context={version:1,role:'record-field'};
    const fingerprint=await messageSourceFingerprint(unit),contextFingerprint=await translationContextFingerprint(context);
    assert.equal(await rpc('cas',{unitId,expectedVersion:prior,change:{kind:'source',source:{unit,sourceVersion:number,fingerprint,contextFingerprint,context}}},s),'committed');
    return {unitId,fingerprint,contextFingerprint,sourceVersion:number,s};
}
async function approve(unit,revisionId,text,expectedVersion=1,expectedHead=null,value) {
    assert.equal(await rpc('cas',mutation(unit,revisionId,text,expectedVersion,expectedHead,value),unit.s),'committed');
}
function mutation(unit,revisionId,text,expectedVersion,expectedHead,value,change={}) {
    return {unitId:unit.unitId,expectedVersion,change:{kind:'revision',revision:{scope:unit.s,unitId:unit.unitId,revisionId,
        locale:'ar',sourceVersion:unit.sourceVersion,sourceFingerprint:unit.fingerprint,contextFingerprint:unit.contextFingerprint,
        provenance:'manual',text,expectedHead,...(value!==undefined&&{value}),...change}}};
}
const directory=emptyDirectoryConfiguration();
directory.site={name:'Fixture',origin:'https://fixture.example',locale:'en'};
directory.datasourceId=base.connectionId;
directory.detailViews={institution:'00000000-0000-4000-8000-000000000171'};
for(const role of ['institution','program','city']){
    const mapping=directory.collections[role];
    mapping.table=role;
    Object.assign(mapping.fields,{id:'id',title:'title',originalPath:'path',institutionId:'institution_id',cityId:'city_id'});
    mapping.scope={field:'visible',value:1};
}
const viewScope=()=>undefined;
viewScope.detailColumns={institution:['title','fee','opens','featured']};
const en=createLiveDirectoryQueries(directory,'stage','postgres',db.query,viewScope);
const ar=createLiveDirectoryQueries(directory,'stage','postgres',db.query,viewScope,role=>role==='institution'
    ? {...base,legacy:{collection:'institutions',keyColumn:'id'}} : undefined);
const ctx={tenant:'stage'};
const detail=(registry,path)=>once(()=>registry['directory.institution.detail'].execute({path},ctx));
const list=(p={})=>once(()=>ar['directory.institution.list'].execute({withTotal:true,limit:2,...p},ctx));
const legacyView=recordLocalizationLegacy(directory,{dataSourceId:base.connectionId,tableName:'institution',viewId:directory.detailViews.institution});
assert.equal(legacyView?.fields.title,'title');
assert.equal(recordLocalizationLegacy(directory,{dataSourceId:base.connectionId,tableName:'institution',viewId:'another-view'}),undefined);
const basic={table_name:'institution',columns:'*',joins:[],page:1,page_size:2,filters:[],sort_col:'title',sort_dir:'asc',search_query:'',search_cols:['title']};
const readList=(p={},vis=['id','title','fee','opens','featured'])=>once(()=>readLocalizedSavedView(db,{owner:'stage',projectId,locale:'ar'},view,policy,vis,{...basic,...p},[{field:'visible',operator:'eq',value:1}],p.filters??[],legacyView));
try {
    await pg.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
        CREATE TABLE city (id integer PRIMARY KEY,title text,path text,visible integer);
        CREATE TABLE institution (id integer PRIMARY KEY,title text,path text,city_id int,institution_id int,visible integer,fee numeric,opens date,featured bool,internal_note text);
        INSERT INTO city VALUES(1,'City','/city/',1);
        INSERT INTO institution VALUES
        (1,'Original','/one/',1,NULL,1,100,'2026-12-01',true,'secret'),
        (2,'Beta','/two/',1,NULL,1,200,'2026-12-01',true,'secret'),
        (3,'Private','/private/',1,NULL,0,300,'2026-12-01',true,'secret');
        GRANT SELECT ON city,institution TO service_role;`);
    await install('postgrest-v1.sql');
    await install('postgrest-read-batch-v1.sql');
    await install('postgrest-write-batch-v1.sql');
    const legacy=await seedSource('title','Original',1,{connectionId:'frontbase:publication',collection:'institutions'});
    await approve(legacy,'old','العنوان المعتمد');
    const originalHistory=sha((await pg.query('SELECT * FROM translations.revisions ORDER BY seq')).rows);
    await install('postgrest-record-localizations-v1.sql');
    await install('postgrest-record-localizations-v1.sql');
    for(let pass=0;pass<2;pass++){
        const backfill=(await pg.query("SELECT translations.backfill_record_localizations_v1($1,'','',1) AS result",[scope])).rows[0].result;
        assert.equal(backfill.processed,1); assert.ok(backfill.next);
        const next=(await pg.query("SELECT translations.backfill_record_localizations_v1($1,$2,$3,1) AS result",
            [scope,backfill.next.unitId,backfill.next.locale])).rows[0].result;
        assert.equal(next.next,null);
    }
    assert.equal(sha((await pg.query('SELECT * FROM translations.revisions ORDER BY seq')).rows),originalHistory);
    await assert.rejects(pg.transaction(async tx=>{
        await tx.exec('SET LOCAL ROLE anon');
        await tx.query('SELECT * FROM translations.record_localizations_v1');
    }),/permission denied/i);

    assert.equal((await detail(en,'/one/'))[0].title,'Original');
    assert.equal((await detail(ar,'/one/'))[0].title,'العنوان المعتمد');
    assert.equal((await readList({search_query:'العنوان'})).rows[0].title,'العنوان المعتمد');
    await pg.query("UPDATE institution SET title='Changed' WHERE id=1");
    await seedSource('title','Changed',2,{connectionId:'frontbase:publication',collection:'institutions',prior:2});
    assert.equal((await detail(en,'/one/'))[0].title,'Changed');
    assert.equal((await detail(ar,'/one/'))[0].title,'العنوان المعتمد');
    // A rolled-back sentinel proves the sparse endpoint actually uses the
    // projection, and that a mismatched pointer falls back to the approved head.
    await assert.rejects(pg.transaction(async tx=>{
        const read=async()=> (await tx.query("SELECT translations.translation_read_batch('read-current-many',$1,$2) AS data",
            [scope,{unitIds:[legacy.unitId],locale:'ar'}])).rows[0].data[0].snapshot.head.text;
        await tx.query(`UPDATE translations.record_localizations_v1 SET fields=jsonb_set(fields,'{title,value}','"projection sentinel"')`);
        assert.equal(await read(),'projection sentinel');
        // Neither an unrelated text key nor a stale or foreign pointer may
        // supply the value. Each negative case starts from the same projection.
        await tx.query(`UPDATE translations.record_localizations_v1 SET fields=jsonb_set(fields,'{title,text}','"untrusted"')`);
        assert.equal(await read(),'projection sentinel');
        for(const [key,value] of Object.entries({revisionId:'wrong revision',unitId:'wrong unit',locale:'fr',
            scope:{...scope,projectId:'other'},withdrawn:true,value:123})){
            await tx.query('SAVEPOINT bad_slot');
            await tx.query(`UPDATE translations.record_localizations_v1 SET fields=jsonb_set(fields,ARRAY['title',$1],$2::jsonb)`,[key,JSON.stringify(value)]);
            assert.equal(await read(),'العنوان المعتمد',key);
            await tx.query('ROLLBACK TO SAVEPOINT bad_slot');
        }
        throw Error('rollback sentinel');
    }),/rollback sentinel/);
    // The content database has no translations schema. Exercise the real HTTP
    // translation adapter against a separate database, counting both boundaries.
    const {translationPersistenceFromSupabase}=await import('../packages/edge-infra/dist/translation.js');
    const {localizeLiveLayout}=await import('../packages/backend/dist/api/live-translation.js');
    const content=await PGlite.create();
    try {
        await content.exec(`CREATE TABLE city (id integer PRIMARY KEY,title text,path text,visible integer);
            CREATE TABLE institution (id integer PRIMARY KEY,title text,path text,city_id int,institution_id int,visible integer,fee numeric,opens date,featured bool);
            INSERT INTO city VALUES (1,'City','/city/',1);
            INSERT INTO institution VALUES (1,'Changed','/one/',1,NULL,1,100,NULL,true),(2,'Beta','/two/',1,NULL,1,200,NULL,true),(3,'Private','/private/',1,NULL,0,300,NULL,true)`);
        let sourceCalls=0,translationCalls=0;
        const separate=createLiveDirectoryQueries(directory,'stage','postgres',async(sql,params)=>{
            sourceCalls++;
            return (await content.query(sql,params)).rows;
        },viewScope);
        const reader=translationPersistenceFromSupabase({url:'https://translations.invalid',serviceKey:'fixture-only',async fetchImpl(input,init){
            const request=new Request(input,init);
            assert.equal(new URL(request.url).pathname,'/rest/v1/rpc/translation_read_batch');
            const {p_operation,p_scope,p_input}=await request.json();
            assert.equal(p_operation,'read-current-many');
            translationCalls++;
            const res=await pg.query('SELECT translations.translation_read_batch($1,$2,$3) AS batch',[p_operation,p_scope,p_input]);
            return Response.json(res.rows[0].batch,{headers:{'cache-control':'no-store'}});
        }});
        for(const locale of ['en','ar'])for(const mode of ['detail','list']){
            sourceCalls=translationCalls=0;
            const result=await separate['directory.institution.'+mode].execute(mode==='detail'?{path:'/one/'}:{withTotal:true,limit:2},ctx);
            const rows=mode==='list'?result[0].rows:result;
            if(mode==='list')assert.equal(result[0].total,2);
            const layout={content:rows.map(row=>({id:'title'+row.id,type:'Heading',props:{text:row.title,
                translationRecord:{connectionId:'frontbase:publication',collection:'institutions',key:[{column:'id',value:row.id}]},
                translationSources:{text:'title'}}}))};
            const out=await localizeLiveLayout(layout,{scope,pageId:'page',sourceLocale:'en',locale,reader,
                recordTranslation:(_record,key)=>key==='title'?'retain':undefined});
            assert.equal(out.content.find(b=>b.id==='title1').props.text,locale==='ar'?'العنوان المعتمد':'Changed');
            if(mode==='list')assert.equal(out.content.find(b=>b.id==='title2').props.text,'Beta');
            assert.deepEqual([sourceCalls,translationCalls],[1,locale==='ar'?1:0]);
            console.log('separate',locale,mode,sourceCalls,translationCalls);
        }
    } finally {await content.close();}
    const sourcePage=await once(()=>en['directory.institution.list'].execute({withTotal:true,limit:2},ctx));
    assert.equal(sourcePage[0].total,2);
    const sourceList=await once(()=>readLocalizedSavedView(db,{owner:tenantId,projectId,locale:null},view,policy,
        ['id','title'],{...basic,search_query:'Changed'},[{field:'visible',operator:'eq',value:1}],[],legacyView));
    assert.deepEqual(sourceList,{total:1,rows:[{id:1,title:'Changed'}]});
    assert.equal((await readList({search_query:'العنوان'})).rows[0].title,'العنوان المعتمد');
    const physical=await seedSource('title','Changed');
    await approve(physical,'new','الإعلان');
    const fee=await seedSource('fee','100');
    await approve(fee,'fee-1','135.5',1,null,135.5);
    const opens=await seedSource('opens','2026-12-01');
    await approve(opens,'date-1','2027-01-15',1,null,'2027-01-15');
    const featured=await seedSource('featured','true');
    await approve(featured,'flag-1','false',1,null,false);
    const other=await seedSource('title','Foreign',1,{s:{...scope,tenantId:'foreign'}});
    await approve(other,'foreign','foreign');
    const hidden=await seedSource('title','Private',1,{id:3});
    await approve(hidden,'hidden','hidden');
    const row=(await detail(ar,'/one/'))[0];
    assert.equal(row.title,'الإعلان');
    assert.equal((await detail(ar,'/private/')).length,0);
    const [matches]=await list({q:'الإعلان'});
    assert.equal(matches.total,1);
    assert.equal(matches.rows[0].id,1);
    const [outOfRange]=await list({offset:5});
    assert.deepEqual(outOfRange,{total:2,rows:[]});
    const full=await readList();
    assert.equal(full.total,2);
    assert.equal(full.rows.length,2);
    assert.ok(full.rows.every(entry=>!Object.hasOwn(entry,'internal_note')));
    const localized=await readList({search_query:'الإعلان'});
    assert.equal(localized.total,1);
    assert.deepEqual(localized.rows[0],{id:1,title:'الإعلان',fee:135.5,opens:'2027-01-15',featured:false});
    const sourceFeePolicy={...policy,fields:policy.fields.map(field=>field.name==='fee'?{...field,mode:'source'}:field)};
    const shared=await once(()=>readLocalizedSavedView(db,{owner:tenantId,projectId,locale:'ar'},view,sourceFeePolicy,
        ['id','title','fee'],{...basic,search_query:'الإعلان'},[{field:'visible',operator:'eq',value:1}],[]));
    assert.deepEqual(shared.rows,[{id:1,title:'الإعلان',fee:100}]);
    const noPage=await readList({page:10});
    assert.deepEqual(noPage,{total:2,rows:[]});
    await assert.rejects(readList({search_query:'secret',search_cols:['internal_note']}),/invalid_identifier/);

    const beforeFailure=await pg.query('SELECT fields FROM translations.record_localizations_v1 ORDER BY tenant_id,connection_id,record_hash');
    const changedTitle=mutation(physical,'good','مراجعة',2,'new');
    const staleFee=mutation(fee,'stale','99',1,'fee-1',99);
    const bad=(await pg.query("SELECT translations.translation_write_batch('cas-many',$1,$2) AS result",
        [scope,{changes:[changedTitle,staleFee]}])).rows[0].result;
    assert.equal(bad,'conflict');
    assert.deepEqual((await pg.query('SELECT fields FROM translations.record_localizations_v1 ORDER BY tenant_id,connection_id,record_hash')).rows,beforeFailure.rows);
    const goodFee=mutation(fee,'clear','null',2,'fee-1',null);
    const good=(await pg.query("SELECT translations.translation_write_batch('cas-many',$1,$2) AS result",
        [scope,{changes:[changedTitle,goodFee]}])).rows[0].result;
    assert.equal(good,'committed');
    assert.equal((await readList({search_query:'مراجعة'})).rows[0].fee,null);
    assert.equal((await pg.query("SELECT count(*) AS n FROM translations.revisions WHERE revision_id='stale'")).rows[0].n,0);
    await pg.query('DELETE FROM translations.heads WHERE tenant_id=$1 AND project_id=$2 AND unit_id=$3 AND locale=$4',[tenantId,projectId,physical.unitId,'ar']);
    assert.equal((await detail(ar,'/one/'))[0].title,'Changed');
    const baked=(await pg.query('SELECT locale,count(*) AS records FROM translations.record_localizations_v1 GROUP BY locale')).rows;
    console.log(JSON.stringify({staging:'disposable PostgreSQL (PGlite)',detailStatements:1,directoryPageAndCountStatements:1,
        savedViewPageAndCountStatements:1,providerRequestsPerRead:1,backfillPasses:2,scope:'passed',history:'passed',lastApproved:'passed',
        atomicBatch:'passed',typedValues:'passed',baked}));
    if (process.argv.includes('--profile')) {
        const {profileLocalizedReads} = await import('./profile-localized-reads.mjs');
        const contentDB = await PGlite.create();
        try {
            await profileLocalizedReads({pg,content:contentDB,directory,scope,seedSource,approve});
        } finally { await contentDB.close(); }
    }
}catch(error){
    console.error(error.code??error.name,error.message);
    process.exitCode=1;
}finally{await pg.close();}
