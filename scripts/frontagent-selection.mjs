// Standalone research mode of frontagent-context-4k. Models are loaded serially.
// The browser receives scoped questions and unlabelled alternatives only.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {browserTrial,browserMiB} from './frontagent-reasoning.mjs';
import {screen,fresh,choices,expressionPrompt,prompt} from './frontagent-reasoning-cases.mjs';
import {rankBank} from './frontagent-reasoning-semantic.mjs';
import {isolate,normalize,operation,catalog,checkFacts,withExamples,shortlist,verifyRoles,verifyRelations} from './frontagent-selection-policy.mjs';
import {probe,tune,exam,confirm,contrasts,validation} from './frontagent-selection-cases.mjs';

const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function task(query,options){
    return [
        {role:'system',content:'Classify the calculation. Pick unknown when a fact is missing. Reply with just the operation.'},
        {role:'user',content:query+'\nChoices: '+options.join(', ')+'.\nOperation:'},
    ];
}
function timing(r){
    const {elapsed,prefill,decode,tokens,prompt,cache,first}=r;
    return {elapsed,prefill,decode,tokens,prompt,cache,first};
}
function adjusted(query,options){
    return [
        {role:'system',content:'Choose the operation for the requested quantity. Use unknown only if a required fact is absent. Options: '+[...options].reverse().join(', ')+'.'},
        {role:'user',content:query+'\nRequired operation:'},
    ];
}
export async function compareSelection(page,profile,free){
    const contrast=process.argv.includes('--contrasts');
    const validate=process.argv.includes('--validation');
    const last=validate||contrast||process.argv.includes('--confirm');
    const held=last||process.argv.includes('--exam');
    const bank=validate?validation:contrast?contrasts:last?confirm:held?exam:process.argv.includes('--tune')?tune:probe;
    const ask=bank===probe?task:adjusted;
    const inputs=bank.map(([,q])=>isolate(q));
    assert(inputs.every(Boolean));
    const questions=inputs.map(({query},i)=>[i,query]);
    const floor=2304;
    let low=free();
    const monitor=setInterval(()=>{
        low=Math.min(low,free());
        if(low<floor)page.close().catch(()=>{});
    },250);
    try{
        assert(low>=3000,'Wait for more free RAM.');
        console.log('Setup',JSON.stringify({profile:profile.id,cases:bank.length,sha:digest(bank),
            prompts:digest(questions.map(([,q])=>[ask(q,[]),expressionPrompt(q,7)])),chrome:page.context().browser().version()}));
        const plain=await rankBank(page,questions,choices,browserMiB);
        const ranked=await rankBank(page,questions,choices,browserMiB,catalog,normalize);
        const demos=await rankBank(page,questions,choices,browserMiB,withExamples([...screen,...fresh]),normalize);
        const warm=await page.evaluate(browserTrial,{messages:prompt('What is 1 plus 2?',0),path:profile.path,question:'What is 1 plus 2?',limit:32});
        console.log('Decoder warmup ms',warm[0].elapsed,'private MiB',await browserMiB(page));
        for(const [i,source] of inputs.entries()){
            assert(free()>floor&&low>=floor,'RAM floor reached');
            const q=source.query;
            const labels=Object.fromEntries(ranked[i].ranked.map(r=>[operation(r.expression),r.expression]));
            const options=Object.keys(labels).sort();
            assert(options.includes('unknown')&&!options.includes('undefined'));
            const trials={};
            const pair=shortlist((last?ranked:demos)[i].ranked.map(r=>[operation(r.expression),+r.score.toFixed(6)]));
            const styles=held?pair?['math','pair']:['math']:['math','name'];
            for(const style of i%2?styles.reverse():styles){
                if(options.length===1){trials[style]={pick:'unknown',elapsed:0};continue}
                const byName=style==='name';
                const allowed=style==='pair'?pair:options;
                if(style==='pair'&&allowed.length===options.length){
                    // This is the exact same request including the grammar.
                    continue;
                }
                const [out]=await page.evaluate(browserTrial,{
                    messages:byName?ask(q,options):expressionPrompt(q,7),path:profile.path,question:q,
                    calc:true,limit:32,expressions:byName?options:allowed.map(name=>labels[name]).sort(),
                    labels:byName?labels:undefined,
                });
                assert(out.warm&&out.constrained&&out.prompt+out.cache<=3072&&out.tokens>0&&!out.cap&&!out.issue);
                const pick=byName?out.label:operation(out.expression);
                assert(pick&&allowed.includes(pick)&&labels[pick]);
                trials[style]={pick,...timing(out)};
            }
            if(held&&pair&&!trials.pair)trials.pair={...trials.math,shared:true};
            const scores=({ranked,ms})=>({ms,order:ranked.map(r=>[operation(r.expression),+r.score.toFixed(6)])});
            const start=performance.now();
            const rule=validate?verifyRelations(q):contrast?verifyRoles(q):checkFacts(q,bank===exam);
            const ruleMs=performance.now()-start;
            console.log('Result',JSON.stringify({index:i,source:source.id,original:scores(plain[i]),revised:scores(ranked[i]),demos:scores(demos[i]),
                selections:trials,rule,ruleMs,low}));
        }
        console.log('Done',JSON.stringify({low,privateMiB:await browserMiB(page)}));
    }finally{clearInterval(monitor)}
}