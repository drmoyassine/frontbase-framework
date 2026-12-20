// Sprint 3D. Generate the last model queue from policy decisions before inference.
import {prepare} from './context.mjs';
import {tuning} from './tuning.mjs';
import {pilot} from './bank.mjs';
import {transfer,schema,units} from './transfer.mjs';
import {train,normal} from './controller.mjs';
import {unit,revised} from './revised.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const file=name=>join(process.env.Q_LAB,name);
const traces=['pilot','tune'].flatMap(t=>readFileSync(file(t+'-horizon.jsonl'),'utf8').trim().split('\n').map(x=>JSON.parse(x)));
const fit=train(await prepare([...pilot,...tuning]),traces);
const plan=[];
for(const {input,row} of await prepare(transfer,schema)){
    const host={...input.host,smart:true,readable:true,arithmetic:true,unit:unit(row.id,units)};
    const {via}=revised({...input,host},fit,normal);
    plan.push({id:row.id,prompt:row.prompt,paired:via==='bounded'});
    console.log(row.id,via);
}
writeFileSync(file('hold.json'),JSON.stringify(plan));
