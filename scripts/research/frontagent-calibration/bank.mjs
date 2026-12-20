// Sprint 3D. Only the rendered request, public fixture data and ID go to the model runner.
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
export function materialize(name,rows){
    const counts=new Map();
    return rows.map(([kind,query,expected,info=null,decoys=[]],index)=>{
        const i=counts.get(kind)??0;
        counts.set(kind,i+1);
        const prompt=info?query+'\n'+info.map(r=>r.join(' | ')).join('\n'):query;
        return {kind,id:name+index,query,info,expected:String(expected),decoys:decoys.map(String),paired:i<2,prompt};
    });
}
export const pilot=materialize('pilot',[
    ['literal','Give me the last word in "Aster Blue Root".','Root'],
    ['literal','Which word comes before the dash in "Plum-Marsh"?','Plum'],
    ['arithmetic','Compute 27 times 8.',216],
    ['arithmetic','What is 81 divided by 9?',9],
    ['lookup','What is the current code for Birch?', 'GLEN',[['Birch','previous','PORT'],['Iris','current','VALE'],['Birch','current','GLEN']],['PORT','VALE']],
    ['lookup','Show me the approved format for Kestrel.','TIF',[['Kestrel','approved','TIF'],['Kestrel','draft','PNG'],['Elm','approved','JPG']],['PNG','JPG']],
    ['missing','What is the cost of 16 notebooks?', 'ASK'],
    ['missing','What is the current code for Rowan?', 'ASK',[['Rowan','previous','GRIT'],['Slate','current','RUSH']],['GRIT','RUSH']],
    ['composition','We packed 16 trays of 12 cups each and lost 9 cups. How many cups remain?',183],
    ['composition','Seven buses carried 24 people each. Then 13 more arrived. How many people in total?',181],
    ['comparison','Choose the cheapest room for at least 9 people. Return its name.', 'Lynx',[['Fox','capacity 8','cost 40'],['Lynx','capacity 9','cost 50'],['Bear','capacity 11','cost 65']],['Fox','Bear']],
    ['comparison','Name the least expensive van that holds 12 or more crates.', 'Dawn',[['Sand','capacity 20','cost 99'],['Pearl','capacity 10','cost 50'],['Dawn','capacity 14','cost 60']],['Sand','Pearl']]
]);
export function exportBank(name,rows){
    assert.equal(new Set(rows.map(x=>x.prompt)).size,rows.length);
    for(const row of rows)assert(!row.decoys.includes(row.expected));
    writeFileSync(join(process.env.Q_LAB,name+'.json'),JSON.stringify(rows.map(({id,prompt,paired})=>({id,prompt,paired}))));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)exportBank('pilot',pilot);
