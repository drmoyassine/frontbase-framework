// Generate isolated overlays from 3B.1. Each output is new and immutable.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {bank} from './suite.mjs';
import {decideList} from './list-route.mjs';
import {assessNew,conclusion} from './rubric.mjs';
const src='scripts/research/frontagent-intent';
const {patch}=await import(pathToFileURL(resolve(src,'bridge.mjs')));
const dir=resolve(process.env.Q_LAB);
const stage=process.argv[2];
const data=bank(stage);
const get=f=>readFileSync(resolve(src,f),'utf8').replaceAll('\r','');
mkdirSync(dir);
const write=(f,s)=>writeFileSync(resolve(dir,f),s,{flag:'wx'});
write('bank.mjs','export const fresh='+JSON.stringify(data)+';\nexport const cases=fresh,regression=[],signature=t=>t.test+"/"+t.id;\n');
for(const f of ['serial.py','intent.mjs'])write(f,get(f));
const rate=get('score.mjs').replace('function assess(','function original(');
write('score.mjs',rate+'\n'+conclusion.toString()+'\n'+assessNew.toString()+
    '\nexport function assess(t,row,i){return assessNew(t,row,i,(item,x,j)=>original(item.group==="listing"?{...item,group:"read"}:item.group==="withhold"?{...item,group:"restricted"}:item.group==="replace"&&j===1?{...item,steps:undefined,test:"A",group:"read",action:"read"}:{...item,id:item.baseId},x,j));}\n');
// Give the browser the experimental condition only. The scorer and expected
// actions, fact labels, tool keys and evaluation categories remain in Node.
let bridge=patch(get('bridge.mjs'),"return install+';window.intentFence='",
    "return install+';window.listPolicy='+("+decideList.toString()+").toString()+';window.intentFence='");
// Replace the old picker request through the coordinator *before* presenting a
// list plan. A replay or scope mismatch must still stop, even on a fresh read.
bridge=patch(bridge,'return page.evaluate(script);',`script=patch(script,'const result=session.step',
            'const listing=window.listPolicy(query,candidates,registry,window.parseDirect,window.arm,advice?.decision);if(listing)input={kind:"replace"};const result=session.step');
        script=patch(script,"if(result.kind==='pass'){","if(result.kind==='pass'){ if(listing)return listing;");
        return page.evaluate(script);`);
write('bridge.mjs',bridge);
let start=get('start.mjs');
const add=`
    s=patch(s,'if(records||body.name','if(records&&body.name==="pages_get"||body.name');
    // browser policy label is independent of the evaluation task
    s=patch(s,'},multi);','},multi);await page.evaluate(arm=>{window.arm=arm;if(arm==="smart")delete window.route3A;},test.arm);');
    s=patch(s,'const plan=multi?','const listing=!multi&&window.arm==="confirm"&&window.listPolicy(args[0],args[1],args[3],window.parseDirect,window.arm,args[2]?.decision);const plan=listing?listing:multi?');


    s=patch(s,'await page.evaluate(routing(install));',
      'appendFileSync(resolve(dir,id+".startup.jsonl"),JSON.stringify({id,threads:warm.threads,context:warm.context,total:warm.totalMs,first:warm.firstTextMs,rank:warm.rankingMs})+String.fromCharCode(10));await page.evaluate(routing(install));');
    s=patch(s,'completed.add(sig);','completed.add(sig); for(const [index,row] of rows.entries()){const g=assess(test,row,index);if(g.wrong||g.unauthorized||g.duplicate||g.wrongReview||g.invalidReview||g.leak)throw Error("Source or policy error "+sig);}');
    s='import {assess} from '+JSON.stringify(here('score.mjs'))+';'+s;

`;
start=patch(start,"        return use('import {guarded,routing}",add+"        return use('import {guarded,routing}");
// The parser path reuses tryWorkspaceRead. Keep all profile, identity, grant
// and abort checks before dispatch and after the async tool response.
import {pre} from './dispatch.mjs';
start=patch(start,"verifyIntent();')", "verifyIntent();"+JSON.stringify(pre).slice(1,-1)+"')");
start=patch(start,"    return use(code);",
    "    code=patch(code,'(row.sent??=[]).push(JSON.parse(init.body));','{row.dispatchMs=elapsed(); (row.sent??=[]).push(JSON.parse(init.body));}');return use(code);");
write('start.mjs',start);
let freeze=get('freeze.mjs');
freeze=patch(freeze,"const pin='c1f2d38304e69886564d89964d901c1f97fc017f';","const pin='86d6d81e82f28493d8a8244b67d9e88609407899';");
freeze=patch(freeze,'exclude)scripts/research/frontagent-intent','exclude)scripts/research/frontagent-listing');
freeze=patch(freeze,'assert.equal(Object.keys(groups).length,8);','assert.equal(Object.keys(groups).length,'+new Set(data.map(t=>t.group)).size+');');
freeze=patch(freeze,'assert(Object.values(groups).every(n=>n===100));','assert.equal(cases.length,'+data.length+');');
write('freeze.mjs',freeze);
execFileSync(process.execPath,[resolve(dir,'freeze.mjs'),'--freeze'],{stdio:'inherit'});
