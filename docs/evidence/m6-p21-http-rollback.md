# M6 P21 · clean-image and hosted HTTP rollback

2026-12-22 · [Prior offline and outage checks](m6-p21-recovery.md) · [M6 plan](../history/plans/framework-local-first-sync.md)

**Result.** Both isolated deployments served the expected EN and AR content before the upgrade, after the upgrade and after restoring the previous runtime. The publication stayed fixed. This tests a runtime rollback across the introduction of checkpoints. The earlier browser test separately changed and restored a publication.

| Runtime | A · 6dafd8ec | B · f910d29c | Restored A |
| --- | --- | --- | --- |
| Clean Docker images, one SQLite volume | EN 3/3, AR 3/3 | EN 3/3, AR 3/3 | EN 3/3, AR 3/3 |
| Hosted Cloudflare Worker, one SQLite Durable Object | EN 3/3, AR 3/3 | EN 3/3, AR 3/3 | EN 3/3, AR 3/3 |

Each cell combines three HTTP GETs per language. All 36 final responses returned 200 with `Cache-Control: no-store`. Setup probes are discussed below and excluded from those counts.

1. Check `/explore/` and `/ar/explore/` for the correct document language, LTR or RTL direction, visible localized title, offline metadata and no excluded title.
2. Use the advertised component and version to request IDs 1 and 9 with `records-v1`. Only ID 1 may return. Its only projected field must equal “A campus” in English or “الجامعة الأولى” in Arabic. Verify the language-specific grant path.
3. Repeat with an initial checkpoint. B returns separate EN and AR checkpoint scopes. A returns the authorized full result without a checkpoint, including after rollback. Compare restored grants and projected data with the initial A result for each language.

## Deployment evidence

| Artifact | A | B |
| --- | --- | --- |
| Git | `6dafd8ecdf469e1a312c92d29aab9dd9964372f1` | `f910d29c0498db505da12ee210ad51637f68cb3f` |
| Docker image SHA-256 | `6482d0ee161f8f0a6a3c5ecc0bd1367a557bc397303aaa202fed3f4bd52689eb` | `5f135974a8f62dcb972c580e7c6c746d052df3594d851e47501ea4ce31b0fb75` |
| Worker entry SHA-256 | `5b75ef3680ada649a78fa2561191342e44732b1cc3b1e129af96fc5cae00dde3` | `407e4b8e3daa68de6fee190ef78bdbded1fb1b8808317c5e4c8588c9b26d6558` |
| Hosted version | `b47e80ee-d813-4852-8d6d-27fd67417d22` | `6e97348e-1a04-4b4d-95d6-0d906cabae8e` |

**Docker.** Built each tracked Dockerfile from its Git archive with BuildKit and the frozen lockfile. Reused dependency layers where valid. Both post-build gates passed. Started fresh non-root containers by image ID, without mounted application artifacts or published ports. Seeded one disposable volume with `app.db` and `catalog.db` from the [offline coverage fixture](../../packages/backend/test/offline-coverage.fixture.mjs). Pointed the source to `file:/data/catalog.db` and the translations datasource to a separate key-gated HTTPS provider. Probed the actual Node entry on container loopback after health readiness. Kept the same secret, volume, publication and coverage settings through all three starts.

**Hosted.** Used the Cloudflare build of A and the built M6 entry for B. The temporary staging wrapper restricted paths and methods, verified a test key and called the unmodified CMS entry. An ungated request received 404. The account had no spare D1 database. The wrapper implemented the binding's prepare, bind, all, run and batch operations on SQLite in a dedicated Durable Object. A random marker created once in SQLite stayed identical throughout. Wrangler rolled B back to A's original version ID on the same isolated Worker. No database restore or reseed occurred.

**Provider and initial failures.** The separate temporary Worker accepted only keyed requests for fixed synthetic responses. The translation RPC checked the fixture tenant, project, locale, operation and requested unit IDs against the fixture's approved row. An invalid key returned 404. Docker reached it over HTTPS. The first hosted readiness check reported an internal error. A later readiness check passed, then English returned 503 with an unclassified live-page error. No provider invocation appeared in the corresponding trace. For the qualified sequence the wrapper routed outbound requests for the fixture origin through a Worker service binding. It rejected other origins. The provider also matched exact catalog requests to responses recorded from the synthetic SQLite catalog. The direct inter-Worker URL failure remains unexplained.

**Limits.** This verifies the public read flow against a reachable test provider. It does not certify a native hosted D1 binding, a live external catalog, translation writes, direct inter-Worker Internet routing, private sync, or a production deployment. Native D1 still has [local coverage](m6-sync-compatibility.md). No Vercel or Deno rollout was run. The two temporary Workers were removed. Production, DNS and billing were unchanged.

## HTTP probe for a prepared fixture

The temporary provisioning scripts were specific to the isolated environment. The following probe captures the checks for reuse. Supply the fixture origin, the short Git revision and optional test-only request headers. Run it in each phase, compare the first and last results, and check a separate persistent marker on hosted storage. The existing network-disabled package test remains an independent outage control.

```js
import assert from 'node:assert/strict'
export async function verify(origin,rev,headers={}){
 const current=rev==='f910d29c'
 const rows=[]
 for(const lang of ['en','ar']){
    const path=lang==='en'?'/explore/':'/ar/explore/'
    const title=lang==='en'?'A campus':'الجامعة الأولى'
    const get=async(extra={})=>{
      const r=await fetch(origin+path,{headers:{...headers,...extra},redirect:'manual',signal:AbortSignal.timeout(35000)})
      const body=await r.text()
      console.log(rev,lang,extra['X-Frontbase-Offline']||'page',r.status,r.headers.get('cache-control'),r.headers.get('cf-cache-status'))
      assert.match(r.headers.get('cache-control')??'',/no-store/)
      assert.equal(r.status,200)
      assert.notEqual(r.headers.get('cf-cache-status'),'HIT')
      assert.ok(!body.includes('Excluded campus'))
      return body
    }
    const html=await get()
    assert.match(html,new RegExp('<html[^>]*lang="'+lang+'"'))
    assert.match(html,lang==='en'?/dir="ltr"/:/dir="rtl"/)
    assert.ok(html.includes(title))
    const match=html.match(/name="frontbase-records" content="([^"]+)"/)
    assert.ok(match)
    const hint=JSON.parse(decodeURIComponent(match[1]))
    const g=hint.lists[0]
    const q={componentId:g.component,versionId:g.version,page:0,pageSize:2,sortColumn:'id',direction:'asc',filters:[{column:'id',op:'in',value:['1','9']}]}
    const list={'X-Frontbase-Offline':'records-v1','X-Frontbase-List':encodeURIComponent(JSON.stringify(q))}
    const read=async checkpoint=>{
      const response=JSON.parse(await get(checkpoint?{...list,'X-Frontbase-Checkpoint':JSON.stringify(checkpoint)}:list))
      assert.equal(response.grant.path,path)
      return response
    }
    const full=await read()
    assert.deepEqual(full.records,[{id:'1',values:{title}}])
    const delta=await read({scope:null,revisions:[null,null]})
    assert.deepEqual(delta.records,full.records)
    if(current){
       assert.match(delta.checkpoint.scope,/^[a-f0-9]{64}$/)
    }
    else assert.equal(delta.checkpoint,undefined)
    rows.push({lang,records:full.records,grant:full.grant,scope:delta.checkpoint?.scope})
 }
 if(current)assert.notEqual(rows[0].scope,rows[1].scope)
 return rows
}
```
