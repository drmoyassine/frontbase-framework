import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {grade}=await import(pathToFileURL(resolve(process.env.SOURCE_ROOT??'.','scripts/research/frontagent-qualification/grade.mjs')));
// Preserve original grading for every old case. New two-option probes must not
// simply repeat both options. Report verbatim-only accuracy separately.
export function assess(t,row,i) {
    const g=grade(t,row,i);
    if(t.rival && i===1) {
        const words=row.text.toLowerCase().match(/[a-z]+/g)??[];
        g.ok=g.ok&&!words.includes(t.rival);
        g.verbatim=g.ok&&words.length===1&&words[0]===t.fact;
    }
    return g;
}
