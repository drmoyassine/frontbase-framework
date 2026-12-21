// Run from repository root at 131b12c8 with built workspace packages.
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtempSync} from 'node:fs';
import assert from 'node:assert/strict';
const load = path => import(pathToFileURL(resolve(path)));
const {sqliteRunner} = await load('packages/edge-infra/dist/index.js');
const {migrateUp, MIGRATIONS, schemaFingerprint} = await load('packages/backend/dist/db/migrations.js');
const dir = process.argv[2];
let expected;
for(let i=0;i<=6;i++) for(const key of i%2?'BC':'CB'){
  const file = 'file:'+join(mkdtempSync(join(dir,'sql-')),'state.db').replaceAll('\\','/');
  for(const phase of ['fresh','restart']){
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
      const ms=Math.round((performance.now()-t)*100)/100;
      assert.deepEqual(result,phase==='fresh'?MIGRATIONS.map(m=>m.version):[]);
      const fingerprint=await schemaFingerprint(db);
      expected??=fingerprint;
      assert.deepEqual(fingerprint,expected);
      if(i)console.log(JSON.stringify({i,key,phase,ms,...counts}));
    }finally{db.close();}
  }
}
