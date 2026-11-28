import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {sqliteRunner} from '@frontbase/edge-infra';
import {savedFormChoices} from '../dist/compat/form-view-choices.js';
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
    console.log('Saved View filters, column permissions, parent keys and tenant isolation passed.');
}
