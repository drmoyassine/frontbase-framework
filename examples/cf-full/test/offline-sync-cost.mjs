// Isolated P20 benchmark. Measures handler wall time, without transport or browser I/O.
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fixture} from '../../../packages/backend/test/offline-coverage.fixture.mjs'

const origin='http://127.0.0.1:8080'
const dir=await mkdtemp(join(tmpdir(),'fb-sync-cost-'))
let site
async function measure(size,path){
    const url=origin+path
    const html=await (await site.render(new Request(url))).text()
    const {locale,lists:[grant]}=JSON.parse(decodeURIComponent(html.match(/name="frontbase-records" content="([^"]+)"/)[1]))
    assert.equal(grant.coverage,'viewed')
    assert.equal(grant.maxRows,size)
    const ids=['1','2','3',...Array.from({length:size-3},(_,i)=>String(i+10))]
    const batches=[]
    for(let i=0;i<size;i+=grant.pageSize){
        const value=ids.slice(i,i+grant.pageSize)
        const input={componentId:grant.component,versionId:grant.version,page:0,pageSize:value.length,
            sortColumn:'id',direction:'asc',filters:[{column:'id',op:'in',value}]}
        batches.push({headers:{'X-Frontbase-Offline':'records-v1','X-Frontbase-List':encodeURIComponent(JSON.stringify(input))},
            prior:{scope:null,revisions:value.map(()=>null)}})
    }
    async function run(mode){
        const start=performance.now()
        let body=0,checkpointBytes=0,rows=0
        for(const batch of batches){
            const headers={...batch.headers}
            if(mode!=='full'){
                headers['X-Frontbase-Checkpoint']=JSON.stringify(batch.prior)
                checkpointBytes+=Buffer.byteLength(headers['X-Frontbase-Checkpoint'])
            }
            const response=await site.render(new Request(url,{headers}))
            const text=await response.text()
            const unchanged=mode==='unchanged'||(mode==='edit'&&batch!==batches[0])
            assert.equal(response.status,unchanged?204:200,text.slice(0,100))
            assert.equal(response.headers.get('cache-control'),'no-store')
            checkpointBytes+=Buffer.byteLength(response.headers.get('X-Frontbase-Checkpoint')??'')
            body+=Buffer.byteLength(text)
            if(unchanged){assert.equal(text,'');continue}
            const {records,checkpoint}=JSON.parse(text)
            if(mode==='seed')batch.prior=checkpoint
            if(mode==='edit')assert.deepEqual(records.map(r=>r.id),['1'])
            rows+=records.length
        }
        assert.equal(rows,mode==='unchanged'?0:mode==='edit'?1:size)
        console.log(JSON.stringify({size,locale,mode,batches:batches.length,body,checkpointBytes,ms:Math.round(performance.now()-start)}))
    }
    await run('seed')
    for(const mode of size===100?['full','unchanged','unchanged','full','full','unchanged']:['full','unchanged'])await run(mode)
    if(locale==='ar')site.approve('تحديث '+size)
    else await site.data.exec('UPDATE institutions SET title=? WHERE id=1',['Changed '+size])
    await run('edit')
    await site.data.exec("UPDATE institutions SET title='A campus' WHERE id=1")
    site.approve(undefined)
}
try{
    site=await fixture(dir,origin)
    await site.data.exec(`WITH RECURSIVE seeds(n) AS (SELECT 10 UNION ALL SELECT n+1 FROM seeds WHERE n<2006)
        INSERT INTO institutions(id,title,path,country)
        SELECT n,printf('Campus %04d · جامعة · International School of Arts and Sciences',n),'/campus-'||n||'/',22 FROM seeds`)
    for(const size of [100,250,2000]){
        site.replace('cost-'+size,['title'],size,'viewed')
        for(const path of ['/explore/','/ar/explore/'])await measure(size,path)
    }
}finally{
    site?.close()
    await rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:250})
}
