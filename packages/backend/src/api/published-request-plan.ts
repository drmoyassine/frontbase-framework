import {listCounts, type PageLayoutData} from '@frontbase/edge-core';
import {compilePolicyInstructions, emptyTemplatePolicy, readTemplatePolicy, type PolicyInstructions, type TemplatePolicy} from '@frontbase/edge-core/template-policy';

import {directoryLayoutQueries,directoryReadPlan} from '@frontbase/edge-core/directory/configuration';

// A hint for subsequent routes on this immutable publication only. No rows or grants.
export const programParentReads=new WeakSet<object>();
type CountPlan = {counts: {id:string;alias:string}[]; required:string[]};
type IndexPlan = {conditional:boolean; defaults:Record<string,boolean|null>};
export type PublishedRequestPlan = {
    version:1;
    data?:ReturnType<typeof directoryReadPlan>;
    counts:CountPlan;
    indexing:IndexPlan;
    instructions:PolicyInstructions;
};

function compileIndexing(policy:TemplatePolicy,locales:readonly string[]):IndexPlan {
    const conditional=policy.rules.some(rule=>rule.settings.values.indexing!==undefined ||
        Object.values(rule.settings.locales??{}).some(value=>value.indexing!==undefined));
    const defaults=Object.fromEntries(locales.map(locale=>{
        const group=policy.defaults;
        const dynamic=conditional && policy.rules.some(rule=>rule.settings.values.indexing!==undefined ||
            rule.settings.locales?.[locale]?.indexing!==undefined);
        return [locale,dynamic ? null : (group.locales?.[locale]?.indexing??group.values.indexing)!=='noindex'];
    }));
    return {conditional,defaults};
}

function countPlan(layout: PageLayoutData) {
    const counts = listCounts(layout.content);
    const required = new Set<string>();
    const byVariable = new Map(counts.map(list => ['lists.'+list.alias+'.count', list.id]));
    const visit = (nodes: PageLayoutData['content']) => { for (const node of nodes) {
        const props = node.props;
        if (props?.directoryResultCount === true && typeof props.directoryResultsFor === 'string') required.add(props.directoryResultsFor);
        const add = (variable: unknown) => {
            if (typeof variable !== 'string') return;
            const id = byVariable.get(variable) ?? /^query\.([\w-]+)\.total$/.exec(variable)?.[1];
            if (id) required.add(id);
        };
        if (Array.isArray(props?.inlineTemplate)) for (const part of props.inlineTemplate) add(part?.variable);
        for (const key of ['text','label','value','content'] as const) {
            const text = props?.[key];
            if (typeof text === 'string' && text.includes('lists.')) for (const match of text.matchAll(/\blists\.[a-z][a-z0-9_]{0,63}\.count\b/g)) add(match[0]);
        }
        if (node.children) visit(node.children);
    } };
    if (counts.length) visit(layout.content);
    return {counts:counts.map(({id,alias})=>({id,alias})),required:[...required]};
}

export function compileRequestPlan(layout:PageLayoutData, locales:readonly string[]):PublishedRequestPlan {
    const policy=readTemplatePolicy(layout.root);
    return {version:1,data:directoryReadPlan(directoryLayoutQueries(layout)),counts:countPlan(layout),indexing:compileIndexing(policy,locales),
        instructions:compilePolicyInstructions(policy)};
}

export type PreparedPolicy = {
    policy:TemplatePolicy;
    indexing?:IndexPlan;
    instructions?:PolicyInstructions;
};
type PreparedLayout = {policy:PreparedPolicy; counts:ReturnType<typeof restoreCounts>};
const prepared=new WeakMap<PageLayoutData,PreparedLayout>();

function restoreCounts(value:CountPlan) {
    return {counts:value.counts, required:new Set(value.required),
        aliases:new Map(value.counts.map(list=>[list.alias,list.id]))};
}

/** Only called by the owner-scoped loader after checking the full content digest and
 * freezing the envelope. A draft or a caller-supplied layout cannot select this path. */
export function registerRequestPlan(layout:PageLayoutData, plan:PublishedRequestPlan) {
    const policy=(layout.root?.templatePolicy as TemplatePolicy|undefined)??emptyTemplatePolicy();
    if (!Object.isFrozen(layout) || !Object.isFrozen(plan) || plan.version!==1 ||
        policy.schemaVersion!==1 || !Array.isArray(policy.rules) ||
        !Array.isArray(plan.instructions?.conditions) || plan.instructions.conditions.length!==policy.rules.length ||
        !plan.instructions.bindings || typeof plan.indexing?.conditional!=='boolean' || !plan.indexing.defaults ||
        !Array.isArray(plan.counts?.counts) || !Array.isArray(plan.counts.required)) throw Error('invalid_request_plan');
    prepared.set(layout,{policy:{policy,indexing:plan.indexing,instructions:plan.instructions},counts:restoreCounts(plan.counts)});
}

export function preparedPolicy(layout:PageLayoutData):PreparedPolicy {
    return prepared.get(layout)?.policy ?? {policy:readTemplatePolicy(layout.root)};
}

const legacyCounts=new WeakMap<PageLayoutData,ReturnType<typeof restoreCounts>>();
export function preparedCounts(layout:PageLayoutData,hasLists:boolean) {
    const loaded=prepared.get(layout)?.counts??legacyCounts.get(layout);
    if (loaded || !hasLists) return loaded;
    const result=restoreCounts(countPlan(layout));
    if (Object.isFrozen(layout)) legacyCounts.set(layout,result);
    return result;
}
