import { z } from 'zod';
import type {KnowledgeText, ProposedAdvice} from '@frontbase/agent/control-plane';
import { proposalAdvice } from './agent-proposals.js';

const label = z.string().min(1).max(384);
const content = z.object({
    appliesWhen:label, exceptions:z.array(label).max(8), advice:proposalAdvice,
}).strict();
const policy = z.object({privateTerms:z.array(label).max(64), cleared:z.array(content).min(1).max(16)}).strict();

/** Project only a registered generalization. Never redact by starting with a
 * transcript. Known terms are supplemental to exact public copy clearance. */
export function publicWording(input:KnowledgeText, privateTerms:readonly string[],
    cleared:readonly KnowledgeText[]):KnowledgeText|null {
    const checked = policy.safeParse({privateTerms,cleared});
    const original = content.safeParse(input);
    if (!checked.success || !original.success) return null;
    const terms = checked.data.privateTerms.map(s=>s.normalize('NFKC').trim()).sort((a,b)=>b.length-a.length);
    if (terms.some(t=>!t)) return null;
    const clean = (value:string) => {
        let text = value.normalize('NFKC');
        if (/[\p{C}<>]/u.test(text)) return '';
        // Recognizable contact information, links and long contact numbers.
        text=text.replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+|\+?\d(?:[ .()-]*\d){6,}/giu,'[private]');
        for (const term of terms) {
            const literal=term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
            text=text.replace(new RegExp(literal,'giu'),'[private]');
        }
        return text.trim();
    };
    const source = original.data;
    const advice:ProposedAdvice = source.advice.kind==='knowledge'
        ? {...source.advice,guidance:clean(source.advice.guidance)}
        : {...source.advice,steps:source.advice.steps.map(clean)};
    const value = content.safeParse({advice,appliesWhen:clean(source.appliesWhen),exceptions:source.exceptions.map(clean)});
    if (!value.success) return null;
    const parts=advice.kind==='knowledge'?[advice.guidance]:advice.steps;
    if (parts.some(p=>!p.replaceAll('[private]','').trim())) return null;
    // Strict equality on the parsed structure, including step order, conditions
    // and exceptions. An unrecognized name cannot pass by changing draft prose.
    return checked.data.cleared.find(item=>JSON.stringify(item)===JSON.stringify(value.data)) ?? null;
}
