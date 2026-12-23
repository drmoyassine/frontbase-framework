// Sprint 3C. Shadow-only diagnostic. No authorization, tools or workspace action.
import {held} from './held.mjs';
import {propose} from './menu.mjs';
import {join} from 'node:path';
import {writeFileSync} from 'node:fs';
const items=held.map(propose).filter(Boolean).map(item=>{
    const lines=item.question.split('\n');
    const choices=lines.filter(s=>/^[A-D]\) /.test(s));
    if(choices.length!==4)throw Error('incomplete menu');
    const question=lines.map(s=>/^[A-D]\) /.test(s)?s[0]+choices[3-'ABCD'.indexOf(s[0])].slice(1):s).join('\n');
    return {...item,question,id:item.id.replace('-plan','-reverse')};
});
writeFileSync(join(process.env.Q_LAB,'reverse.json'),JSON.stringify(items));
