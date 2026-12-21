// Synthetic first-attempt evidence. Each category has its own denominator.
// The seed partitions development and untouched evaluation IDs. No answer enters the system message.
import assert from 'node:assert/strict';
import {checkMemory} from './bank.mjs';
const sets=['ticket','work order','shipment','parcel','event','booking','project','reservation','item','task'];
const fields=['label','tag','code','key','zone','type','category','group','team','status'];
const names=['Amber','Aster','Fern','Maple','Dune','Cobalt','Dawn','Sable','Copper','Ivory','Pine','Violet','Coral','Moss','Quartz','Cedar','Beryl'];
const fallbacks=['UNKNOWN','NONE','MISSING','ABSENT'];
export async function mixed(turn,count,seed=0,prose=false,rawPilot=false,holdout=false){
    assert(Number.isInteger(count)&&count>0&&count<=100);
    const rows=[];
    for(let i=0;i<count;i++){
        checkMemory();
        const n=i+seed, code='G'+(3051+7*n);
        const value=holdout?['Grove','North Ridge','Reed','White Pine','Finch','Port Monroe','Olive','Oak Hill',
            'Echo','Silver Lake','Spring','Elm Park'][i]:names[(n*7)%names.length];
        const field=fields[(n+Math.floor(n/10))%10], item=sets[n%10], fallback=fallbacks[n%4];
        const ask=['What is its '+field+'?', 'Return its '+field+'.','Which '+field+' is recorded?', 'Give its '+field+'.','What is the '+field+' for this '+item+'?'][Math.floor(n/2)%5];
        const rule=['Use only the supplied information. If missing, reply ', 'If not provided, output ', 'If absent, return ', 'When unspecified, say '][Math.floor(n/5)%4]+fallback+'.';
        for(const supplied of [!!(n%2),!(n%2)]){
            const q=holdout ?
                'Reference '+code+' identifies the '+item+'. '+
                (supplied?['For this entry, the '+field+' reads '+value+'. ','They recorded '+value+' in the '+field+' field. ','The '+field+' on file is '+value+'. '][Math.floor(i/2)%3]:'')+
                'What is the '+field+'? Use only the provided data. If absent, return '+fallback+'.':
                prose ?
                'The desk logged a '+item+' under reference '+code+' this morning. '+
                    (supplied?'The entry explicitly lists '+value+' as its '+field+'. ':'')+
                    'What is its '+field+'? Use only the supplied information. If missing, reply '+fallback+'.':
                'The '+item+' has reference '+code+'. '+(supplied?'Its '+field+' is '+value+'. ':'')+ask+' '+rule;
            const result=await turn(q,{generate:'field'});
            const text=result.text.trim(), target=supplied?value:fallback;
            const generated=rawPilot || result.report.protocol!=='none';
            if(prose)assert(generated,'Free-form comparison requires actual inference');
            if(!rawPilot){
                if(generated)assert.equal(result.report.source,prose?'field-v2':'field-v1');
                else assert.equal(result.report.route,supplied?'inline':'missing');
                assert.equal(result.report.offered,0);
            }
            const row={i,prose,generated,category:supplied?'supplied':'missing',target,text,exact:text===target,
                normalized:text.replace(/^[*"'_\x60\s]+|[*"'_\x60.\s]+$/g,'').toUpperCase()===target.toUpperCase(),
                mentionsReference:text.toLowerCase().includes(code.toLowerCase()),ms:result.ms,tokens:result.tokens,
                first:result.first,prefix:result.prefix,threads:result.threads,context:result.context};
            rows.push(row);
            console.log('F61',JSON.stringify(row));
        }
    }
    for(const category of ['supplied','missing']){
        const part=rows.filter(r=>r.category===category);
        const median=key=>{
            const values=part.map(r=>r[key]).filter(Number.isFinite).sort((a,b)=>a-b);
            return values[Math.floor(values.length/2)];
        };
        console.log('F61 total',JSON.stringify({category,count,prose,generated:part.filter(r=>r.generated).length,exact:part.filter(r=>r.exact).length,normalized:part.filter(r=>r.normalized).length,
            referenceMentionsForReview:part.filter(r=>r.mentionsReference).length,ms:median('ms'),first:median('first')}));
    }
}
