import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {migrateUp} from '../dist/db/migrations.js';
import {PagesStore} from '../dist/api/pages-store.js';
import {resolvePublishedPageForTenant} from '../dist/tenancy/serving.js';

test('mutable cloud drafts, version labels and visibility never bypass publication',async()=>{
    const db=sqliteRunner(':memory:');
    await migrateUp(db);
    const now=new Date().toISOString();
    const read=slug=>resolvePublishedPageForTenant(db,slug,'/',{publishedOnly:true});
    for(const slug of ['atlas','boreal']){
        const pages=new PagesStore(db,slug,true,'frontbase.app');
        await pages.ensureHomepage(now);
        const [home]=await pages.list();
        const layout=text=>({root:{},content:[{type:'Heading',id:'heading',props:{content:text}}]});
        await pages.update(home.id,{layoutData:layout(slug)},now);
        assert.equal((await pages.publish(home.id,'local',now)).previewUrl,'https://'+slug+'.frontbase.app/');
        await pages.update(home.id,{layoutData:layout('Private draft')},now);
        await pages.snapshot(home.id,JSON.stringify(layout('Fake')),null,'Published '+now,now);
    }
    for(const slug of ['atlas','boreal']){
        assert.equal((await read(slug)).layout.content[0].props.content,slug);
        const pages=new PagesStore(db,slug,true);
        const [home]=await pages.list();
        await pages.update(home.id,{isPublic:false},now);
        assert.equal(await read(slug),null);
        await pages.unpublish(home.id,now);
        assert.equal(await read(slug),null);
    }
    assert.equal(await read('missing'),null);
});
