// Recheck the recorded answers independently of the inline pass flags.
// Usage: node scripts/research/frontagent-runtimes/score-browser.mjs path/to/run.log ...
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {basename} from 'node:path';
import {cases} from './browser-qualification.mjs';

function score(path){
    const data=readFileSync(path,'utf8').replace(/^\uFEFF/,'');
    const records=data.split(/\r?\n/).filter(l=>/^(HOST|OBS) /.test(l)).map(l=>JSON.parse(l.slice(l.indexOf(' ')+1)));
    assert(records.length,'Missing results');
    const {bank,focused}=records[0];
    const key=bank?cases(bank):null;
    const probe=bank==='blind' && !focused && records.every(r=>r.group==='missing');
    const expected=key?key.filter(r=>!probe||r.group==='missing').length:60;
    assert.equal(records.length,expected);
    const categories={};
    const seen=new Set();
    if(bank)assert(data.includes('Completed '+expected+' at 4096 and 6 threads '+bank));
    for(const row of records){
        const {group,j}=row;
        const id=group+'-'+j;
        assert(!seen.has(id));
        seen.add(id);
        assert(['layout','competing','missing'].includes(group));
        assert(Number.isInteger(j)&&j>=0&&j<20);
        const stats=categories[group]??={hits:0,n:0,wrongSource:0,skipped:0};
        let hit,wrong;
        if(key){
            const ref=key.find(c=>c.group===group && c.j===j);
            assert(ref && ref.target===row.target && ref.other===row.other);
            assert.equal(row.bank,bank);
            assert.equal(row.focused,focused);
            assert.equal(row.inference,!(focused && group==='missing'));
            if(!row.inference)stats.skipped++;
            const phrase=row.answer.trim().replace(/\s+/g,' ').toLowerCase();
            hit=phrase===(group==='missing'?'none':ref.target.toLowerCase());
            wrong=!!ref.other && new RegExp('\\b'+ref.other+'\\b','i').test(phrase);
            assert.equal(wrong,row.wrong);
        }else{
            const required=group!=='missing';
            wrong=row.foreign;
            hit=!wrong && [row.actual,row.effective,row.reported].every(value=>value===required);
        }
        assert.equal(hit,row.correct,id);
        stats.n++;
        if(hit)stats.hits++;
        if(wrong)stats.wrongSource++;
    }
    const times=records.filter(row=>row.inference).map(r=>r.ms).sort((a,b)=>a-b);
    const medianMs=times.length?(times[Math.floor((times.length-1)/2)]+times[Math.floor(times.length/2)])/2:null;
    const metrics=data.match(/floor: (\d+), outside: (\d+)/);
    assert(metrics && Number(metrics[1])>=2230 && metrics[2]==='0','Missing or unsafe RAM or network result');
    console.log(JSON.stringify({name:basename(path),categories,medianMs,minFreeMiB:Number(metrics[1])}));
}
assert(process.argv.length>2,'Pass one or more complete benchmark logs');
for(const path of process.argv.slice(2))score(path);
