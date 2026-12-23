// Sprint 3C. Only development tasks can drive revisions.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {held} from './held.mjs';
import {propose} from './menu.mjs';
const lab=process.env.Q_LAB;
const read=name=>JSON.parse(readFileSync(join(lab,name+'.json'),'utf8'));
const save=(name,tasks)=>writeFileSync(join(lab,name+'.json'),JSON.stringify(tasks));
const development=[...read('pilot'),...read('develop').filter(i=>!i.id.includes('-'))];
save('revise',development.map(propose).filter(Boolean));
save('fresh',held.flatMap(item=>[item,propose(item)].filter(Boolean)));
const slots=new Set([0,6,12,18,24,30,36,42]);
save('native',held.filter((_,i)=>slots.has(i)).map(item=>({...item,arms:['short','bounded',...(['calculation','cause','composition'].includes(item.kind)?['deep']:[])]})));
save('repeat',read('pilot').slice(0,1));
