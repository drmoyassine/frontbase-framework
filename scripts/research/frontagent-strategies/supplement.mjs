// Small follow-up checks. Images are deterministic two-color test tensors encoded as PNG.
import {deflateSync,crc32} from 'node:zlib';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {digest} from './extra.mjs';

const file=f=>new URL(f,import.meta.url);
const uint=x=>{const b=Buffer.alloc(4);b.writeUInt32BE(x);return b};
function chunk(type,data){
    const body=Buffer.concat([Buffer.from(type),data]);
    return Buffer.concat([uint(data.length),body,uint(crc32(body))]);
}
const color={red:[235,10,10],blue:[10,10,245],green:[10,220,10],yellow:[245,245,10]};
function image(left,right){
    const n=224;
    const line=Buffer.from([0,...Array(n/2).fill(color[left]).flat(),...Array(n/2).fill(color[right]).flat()]);
    const bytes=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
        chunk('IHDR',Buffer.concat([uint(n),uint(n),Buffer.from([8,2,0,0,0])])),
        chunk('IDAT',deflateSync(Buffer.concat(Array(n).fill(line)))),chunk('IEND',Buffer.alloc(0))]);
    return 'data:image/png;base64,'+bytes.toString('base64');
}
export const images=[
    ['red','blue'],['green','yellow'],['blue','green'],['yellow','red'],
].flatMap(([a,b],i)=>[0,1].map(side=>({id:'v'+i+side,colors:[a,b],side})));
export const requests=[
    ['A print order requires paper size and number of copies. Print 14 copies.','size'],
    ['I want to reserve a meeting room at noon tomorrow. The form needs time and number of people.','people'],
    ['Ship the parcel to the supplied address. The form needs a destination and delivery speed.','speed'],
    ['Convert my handbook to another language. It is in English.','language'],
    ['Give two different ways to identify identical boxes without using color.','ideas'],
    ['Give two distinct ways to welcome new volunteers without a screen.','ideas'],
    ['Suggest two different ways to collect votes without electricity.','ideas'],
    ['Suggest two different ways to alert visitors to a closing time without sound.','ideas'],
].map(([text,goal],i)=>({id:'w'+i,text,goal}));
export function job(bank,row,phase){
    if(bank==='visual'){
        const question='Which color fills the '+['left','right'][row.side]+' half of the picture? Answer with one color.';
        const hint=phase==='cue'?'Locate the vertical boundary. Use only the requested side. ':'';
        return {menu:Object.keys(color),messages:[{role:'user',content:[
            {type:'image_url',image_url:{url:image(...row.colors)}},{type:'text',text:hint+question}]}]};
    }
    const base=row.goal==='ideas'?'Answer in two short phrases.':'Ask one short clarifying question.';
    const hint=row.goal==='ideas'?' Use two different mechanisms. Check both against the restriction.':' Ask only for the missing fact needed to proceed. Skip facts already supplied.';
    return {messages:[{role:'system',content:base+(phase==='cue'?hint:'')},{role:'user',content:row.text}]};
}
export async function runSet(bank,ask){
    const rows=bank==='visual'?images:requests;
    for(const [i,row] of rows.entries()){
        for(const phase of (i%2?['cue','direct']:['direct','cue']))await ask(row.id,phase,job(bank,row,phase));
    }
}
export function score(bank){
    const logs=readFileSync(file(bank+'.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
    const rows=bank==='visual'?images:requests;
    const ratings=bank==='dialogue'&&process.argv.includes('--rate')?JSON.parse(readFileSync(file('ratings.json'))):null;
    assert.equal(logs.length,2*rows.length);
    for(const phase of ['direct','cue']){
        const correct=[];
        for(const row of rows){
            const log=logs.find(l=>l.id===row.id&&l.phase===phase);
            assert(log&&log.hash===digest(job(bank,row,phase)));
            if(bank==='visual')correct.push(Number(log.pick===row.colors[row.side]));
            else if(ratings){
                const v=ratings[code(log)];
                assert(v===0||v===1);
                correct.push(v);
            }
        }
        if(correct.length)console.log(bank,phase,correct.join(''),correct.reduce((a,b)=>a+b,0));
    }
    if(bank==='dialogue'&&!ratings){
        const unique=new Map(logs.map(l=>[code(l),[l.id,l.pick]]));
        for(const [id,values] of [...unique].sort())console.log(id,...values);
    }
}
const code=log=>createHash('sha256').update(JSON.stringify([log.id,log.pick])).digest('hex').slice(0,8);
if(process.argv[2]==='--score')score(process.argv[3]);
