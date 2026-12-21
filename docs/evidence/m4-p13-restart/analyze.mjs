// Analyze the repeated comparisons as blocks, keeping diagnostics separate.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const root=process.argv[2];
const median=xs=>{
  const x=xs.toSorted((a,b)=>a-b), h=Math.floor(x.length/2);
  return (x[h]+x[x.length-1-h])/2;
};
const avg=x=>x.reduce((a,b)=>a+b,0)/x.length;
const f=x=>x.toFixed(2);
const columns=['health','listen','http','read','render','feature','total'];
let sha;
for(const mode of ['plain','trace']){
  if(!fs.existsSync(join(root,mode+'.jsonl')))continue;
  const [meta,...rows]=fs.readFileSync(join(root,mode+'.jsonl'),'utf8').trim().split(/\r?\n/).map(x=>JSON.parse(x));
  const trace=mode==='trace';
  const order=trace?['BDC','CDB','DCB','BCD','CBD','DBC']:['BCCB','CBBC'];
  assert.equal(meta.mode,mode);
  assert.equal(rows.length,trace?36:96);
  sha??=meta.entries;
  assert.deepEqual(meta.entries,sha);
  const blocks=Object.values(Object.groupBy(rows,r=>r.block));
  assert.equal(blocks.length,trace?12:24);
  blocks.forEach((block,i)=>{
    assert.equal(block.map(x=>x.arm).join(''),order[i%order.length]);
    block.forEach((x,j)=>{
      assert.equal(x.index,j);
      assert.equal(x.block,i+1);
      assert(Math.abs(x.health+x.feature-x.total)<.004);
      assert(Math.abs(x.read+x.render-x.feature)<.004);
      if(trace){
        const gap=x.listen-x.sessionWall-x.migrationWall-x.stateWall-x.preloadWall-x.consoleWall-x.apiWall-x.serveWall;
        assert(gap>=0&&gap<5000);
        x.beforePreloadWall=gap;
        x.beforeDbWall=gap+x.preloadWall;
        x.afterPreloadWall=x.health-x.beforeDbWall;
        x.migrationAndSeedWall=x.migrationWall+x.sessionWall;
      }
    });
  });
  function compare(key,a,b){
    const series=arm=>rows.filter(x=>x.arm===arm).map(x=>x[key]);
    const center=(g,arm)=>avg(g.filter(x=>x.arm===arm).map(x=>x[key]));
    const delta=blocks.map(g=>center(g,b)-center(g,a));
    const sorted=delta.toSorted((x,y)=>x-y);
    // Conservative two-sided order statistic interval, exact under independent
    // continuous block differences. 7th to 18th / 24 or 3rd to 10th / 12.
    const k=trace?3:7;
    const noise=blocks.map(g=>Math.abs(g[1][key]-g[2][key]));
    const split=[0,1].map(i=>median(delta.filter((_,j)=>j%2===i)));
    console.log([key,f(median(series(a))),f(median(series(b))),f(median(delta)),f(sorted[k-1]),f(sorted.at(-k)),delta.filter(x=>x>0).length,...split.map(f),trace?'-':f(median(noise))].join(' '));
  }
  for(const [a,b] of (trace?['BC','DC']:['BC'])){
    console.log(mode,a,b,'metric left right paired lo hi positive odd even identicalAbs');
    const fields=trace?[...columns,'cpu',...Object.keys(rows[0]).filter(k=>k.endsWith('Wall')||k.endsWith('Cpu'))]:columns;
    for(const key of fields) compare(key,a,b);
  }
}
