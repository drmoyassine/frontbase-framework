// Execute the exact backend projection and checkpoint contract in local runtimes.
// This checks portable logic, not each host's network, durable storage or billing.
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const require=createRequire(import.meta.url)
const {Miniflare,convertV4MiniflareOptions}=createRequire(require.resolve('wrangler'))('miniflare')
const code=(await build({stdin:{resolveDir:fileURLToPath(new URL('.',import.meta.url)),contents:`
import {approvedLists,offlineSite,permittedList,offlineRows,offlineDelta} from '../../../packages/backend/dist/api/offline-list-policy.js'
export async function probe(){
    const result=[]
    function check(test){if(!test)throw Error('Projection or isolation failure')}
    for(const locale of ['en','ar']){
        const origin='https://example.invalid', path=locale==='ar'?'/ar/list/':'/list/'
        const list={path,component:'grid',source:'source',table:'campuses',view:'active',fields:['title']}
        const raw=JSON.stringify({origin,deployment:'test',lists:[list]})
        const rules=approvedLists(raw,new URL(path,origin))
        check(rules&&!approvedLists(raw,new URL(path,'https://other.invalid')))
        const grantFor=async owner=>permittedList({...rules,site:await offlineSite(owner,origin,'test')},
            'grid','default',{dataSourceId:'source',tableName:'campuses',viewId:'active'},12)
        const grant=await grantFor('one')
        const query={page:0,pageSize:2,sortColumn:'id',direction:'asc',filters:[{column:'id',op:'in',value:['2','1']}]}
        const a={id:1,title:locale==='ar'?'جامعة':'College',secret:'never'},b={id:2,title:'B'}
        const delta=(rows,prior,target=grant,lang=locale,view='active')=>offlineDelta(
            offlineRows(target,query,rows,rows.length),query,'pub',lang,view,JSON.stringify(prior))
        const first=await delta([a,b],{scope:null,revisions:[null,null]})
        const prior=first.checkpoint
        check(first.records.length===2&&!JSON.stringify(first).includes('never'))
        check(!offlineRows(grant,query,[{...a,id:3}],1))
        check(!(await delta([a,b],prior,await grantFor('two'))))
        check(!(await delta([a,b],prior,grant,locale==='ar'?'en':'ar')))
        check(!(await delta([a,b],prior,grant,locale,'changed')))
        check((await delta([a,b],prior)).records.length===0)
        const next=await delta([{...a,title:a.title+'!'}],prior)
        check(next.records.length===1&&next.records[0].values.title===a.title+'!'&&next.checkpoint.revisions[0]===null)
        result.push([locale,prior,next.checkpoint])
    }
    return result
}`},write:false,bundle:true,format:'esm',platform:'neutral',mainFields:['module','main']})).outputFiles[0].text
const source=code+'\nconsole.log(JSON.stringify(await probe()))'
function execute(cmd,args){
    const raw=execFileSync(cmd,args,{input:source,encoding:'utf8',timeout:60000})
    return JSON.parse(raw)
}
const expected=execute(process.execPath,['--input-type=module'])
console.log('PASS Node EN/AR')
assert.deepEqual(execute('deno',['run','--no-prompt','-']),expected)
console.log('PASS Deno EN/AR')
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:code+'\nexport default {async fetch(){return Response.json(await probe())}}',compatibilityDate:'2026-09-07'}))
try{
    const response=await mf.dispatchFetch('http://localhost/')
    assert.equal(response.status,200)
    assert.deepEqual(await response.json(),expected)
    console.log('PASS workerd EN/AR')
}finally{await mf.dispose()}
if(process.argv.includes('--docker')){
    assert.deepEqual(execute('docker',['run','--pull=never','--network=none','--rm','-i','node:22-slim','node','--input-type=module']),expected)
    console.log('PASS Docker Node 22 EN/AR')
}
