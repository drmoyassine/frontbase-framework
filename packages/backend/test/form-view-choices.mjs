import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {sqliteRunner} from '@frontbase/edge-infra';
import {servingWork} from '../dist/api/live-serving-work.js';
import {requestFormChoices,savedFormChoices} from '../dist/api/form-view-choices.js';
if(!process.argv[2]){
    const dir=await mkdtemp(join(tmpdir(),'form-view-'));
    try {
        const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),dir],{stdio:'inherit'});
        assert.equal(child.status,0);
    } finally {await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
} else {
    const dir=process.argv[2];
    const url=pathToFileURL(join(dir,'test.db')).href;
    const db=sqliteRunner(url);
    await db.exec('CREATE TABLE programs (id INTEGER PRIMARY KEY, title TEXT, campus TEXT, visible INTEGER, private_note TEXT)');
    await db.exec("INSERT INTO programs VALUES (1,'Physics','A',1,'private'),(2,'History','B',1,'private'),(3,'Hidden','A',0,'private')");
    await db.close?.();
    const view={id:'allowed',datasource_id:'test',target_table:'programs',binding_columns:['id','title','campus'],filters:[{field:'visible',operator:'eq',value:1}]};
    const host={syncFor:owner=>({getView:async id=>owner==='a'&&id==='allowed'?view:null,getDatasource:async()=>({id:'test',kind:'sqlite',config:{url}})})};
    const source={datasourceId:'test',viewId:'allowed',table:'programs',valueColumn:'id',labelColumn:'title',dependency:{field:'campus',column:'campus'}};
    assert.deepEqual(await savedFormChoices(host,'a',source),[{value:'1',recordKey:1,label:'Physics',parent:'A'},{value:'2',recordKey:2,label:'History',parent:'B'}]);
    await assert.rejects(savedFormChoices(host,'b',source));
    await assert.rejects(savedFormChoices(host,'a',{...source,labelColumn:'private_note'}));
    await assert.rejects(savedFormChoices(host,'a',{...source,table:'other'}));
    // One request reads the current schema once, then each distinct,
    // authorized column projection once. No binding or credential crosses
    // requests, even if the selected view ID stays the same.
    let schemaReads=0, dataReads=0, localized=0, title='Physics', revoked=false, ambiguous=false;
    const remote={
        syncFor:owner=>({
            getView:async id=>owner==='a'&&!revoked&&id===view.id?view:null,
            getDatasource:async()=>({id:'test',kind:'supabase',config:{url:'https://db.example.test',serviceKey:'test-key'}}),
        }),
        externalFetch:async(input,init)=>{
            const request=new Request(input,init);
            if(request.headers.get('accept')==='application/openapi+json'){
                schemaReads++;
                return Response.json({swagger:'2.0',paths:{'/programs':{get:{}}},definitions:{
                    programs:{properties:{id:{type:'integer'},title:{type:'string'},campus:{type:'string'},visible:{type:'integer'}}},
                }});
            }
            assert.match(request.url,/\/programs\?/);
            dataReads++;
            const row={id:1,title,campus:'A'};
            return Response.json(ambiguous?[row,row]:[row],{headers:{'Content-Range':ambiguous?'0-1/2':'0-0/1'}});
        },
    };
    const work=servingWork();
    const start=(owner='a')=>requestFormChoices(remote,owner,async(_source,rows)=>{localized++;return rows;},work);
    const request=start();
    const [first,repeat,other]=await Promise.all([request(source),request({...source}),request({...source,labelColumn:'campus'})]);
    assert.deepEqual([schemaReads,dataReads,localized],[1,2,2]);
    assert.deepEqual([work.schemaReads,work.choiceReads,work.choiceReuses],[1,2,1]);
    first[0].label='edited';
    assert.equal(repeat[0].label,'Physics');
    assert.equal(other[0].label,'A');
    await assert.rejects(request({...source,labelColumn:'private_note'}),/columns_unavailable/);
    title='Chemistry';
    assert.equal((await start()(source))[0].label,'Chemistry');
    assert.deepEqual([schemaReads,dataReads],[2,3]);
    revoked=true;
    await assert.rejects(start()(source),/view_unavailable/);
    revoked=false;
    await assert.rejects(start('b')(source),/view_unavailable/);
    assert.deepEqual([schemaReads,dataReads],[2,3]);
    ambiguous=true;
    const retry=start();
    await assert.rejects(retry(source),/invalid_form_option/);
    ambiguous=false;
    assert.equal((await retry(source))[0].label,'Chemistry','failed projection is discarded');
    console.log('Saved View filters, column permissions, parent keys and tenant isolation passed.');
}
