// Feed to the C container on stdin. Measure opening the file separately from migration and its first subsequent query.
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtempSync} from 'node:fs';
import assert from 'node:assert/strict';
const load = path => import(pathToFileURL(resolve('/app',path)));
const {sqliteRunner} = await load('packages/edge-infra/dist/index.js');
const {migrateUp, MIGRATIONS, schemaFingerprint} = await load('packages/backend/dist/db/migrations.js');
const dir='/data';
assert(process.getuid()!==0);
let expected;
for(let i=0;i<=6;i++) for(const key of i%2?'BC':'CB'){
  const file = 'file:'+join(mkdtempSync(join(dir,'sql-')),'state.db').replaceAll('\\','/');
  for(const phase of ['fresh','restart']){
    const started=performance.now();
    const db = sqliteRunner(file), counts = {exec:0,query:0,batches:0,statements:0};
    const instrument = r => ({
      ...r,
      exec(...a){counts.exec++;return r.exec(...a);},
      query(...a){counts.query++;return r.query(...a);},
      atomicWrite(s){counts.batches++;counts.statements+=s.length;return r.atomicWrite(s);},
    });
    const runner=instrument(db);
    if(key==='C')runner.sqliteMigrationTransaction=work=>db.sqliteMigrationTransaction(tx=>work(instrument(tx)));
    else delete runner.sqliteMigrationTransaction;
    try{
      const t=performance.now();
      const result=await migrateUp(runner);
      const now=performance.now();
      const ms=Math.round((now-t)*100)/100;
      await db.query('SELECT count(*) AS n FROM _migrations');
      const end=performance.now();
      const open=+(t-started).toFixed(2),read=+(end-now).toFixed(2),total=+(end-started).toFixed(2);
      assert.deepEqual(result,phase==='fresh'?MIGRATIONS.map(m=>m.version):[]);
      const fingerprint=await schemaFingerprint(db);
      expected??=fingerprint;
      assert.deepEqual(fingerprint,expected);
      if(i)console.log(JSON.stringify({i,key,phase,open,ms,read,total,...counts}));
    }finally{db.close();}
  }
}
