// Sprint 3C. Mechanical second row of each category, paired with the original direct scores.
import {held} from './held.mjs';
import {join} from 'node:path';
import {writeFileSync} from 'node:fs';
const lab=process.env.Q_LAB;
const second=held.filter((_,i)=>i%6===1);
writeFileSync(join(lab,'second.json'),JSON.stringify(second));
