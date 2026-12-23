// Sprint 3C. Paired sensitivity test. Change presentation only. No new labels.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const file=name=>join(process.env.Q_LAB,name+'.json');
const list=['direction','transfer'].flatMap(bank=>JSON.parse(readFileSync(file(bank))));
const mirrored=list.map(item=>{
    const [header,more,less,unknown,request]=item.question.split('\n');
    return {...item,question:[header,unknown,less,more,request.replace('higher, lower, unclear','unclear, lower, higher')].join('\n')};
});
writeFileSync(file('mirror'),JSON.stringify(mirrored));
