import {compileRowShells, type RowShell} from './row-shell.js';
import {nativeFormDisplayCopy, publicFormDraftSchema, type PublicFormDraft} from '../forms/public-form.js';
import {isSimpleInterpolation} from '../liquid-core/sync.js';
import {compilePublishedLiquid, type PublishedLiquid} from './lib/published-liquid.js';
import {applyBlockVersion, walkBlockTree} from '../block-versions.js';
import {bindingWithTemplateFields, liveViewBindingSchema, templateRecordFields} from '../directory/live-list.js';
import {compileRowInstructions, type RowInstruction} from './row-instructions.js';
import {classifyComponent} from './classification.js';
import {buildResponsiveCSS, buildVisibilityCSS} from './styleHelpers.js';
import type {PageComponent, PageLayoutData} from './types.js';

type Skeleton = {
    type: string;
    classification: ReturnType<typeof classifyComponent>;
    styleInput: string;
    responsiveCss: string;
    visibilityCss: string;
};
export type PublishedRenderPlan = {
    version: 1;
    nodes: Array<[string, Skeleton]>;
    forms?: Array<[string, {input:string; form:PublicFormDraft; en:Record<string,string>; ar:Record<string,string>}]>;
    liquid?: Array<[string,PublishedLiquid]>;
    lists: Array<[string, {input: string; columns?: string[]; row?: RowInstruction[]; shells?: (RowShell | null)[]}]>;
};

type Binding = {columnOrder?: string[]};
const key = (id: string, version = 'default') => JSON.stringify([id, version]);
const styleInput = (node: PageComponent) => JSON.stringify([node.stylesData || node.styles, node.visibility]);

/** Shared field projection for the compiler and compatibility request path. */
export function publicationListColumns<T extends Binding>(layout: PageLayoutData, node: PageComponent, binding: T): T {
    const children = node.children ?? [];
    const policy = node.type === 'Card' ? layout.root?.templatePolicy : undefined;
    if (!policy) return bindingWithTemplateFields(binding, children);
    const policyNode = {id: '$template-policy', type: 'Text', props: {templatePolicy: policy}};
    const projected = bindingWithTemplateFields(binding, [...children, policyNode]);
    const fields = templateRecordFields([policyNode]);
    return {...projected, columnOrder: [...new Set([...projected.columnOrder ?? [], ...fields])]};
}

/** Data-only render instructions. Every list still executes through the current scoped reader. */
export function compilePublishedRenderPlan(layout: PageLayoutData): PublishedRenderPlan {
    const nodes: PublishedRenderPlan['nodes'] = [];
    const lists: PublishedRenderPlan['lists'] = [];
    const forms: NonNullable<PublishedRenderPlan['forms']> = [];
    const expressions = new Map<string,PublishedLiquid>();
    const visited = new Set<string>();
    function compileValues(value:unknown):void {
        if(typeof value==='string'){
            if((!value.includes('{{')&&!value.includes('{%'))||visited.has(value)||isSimpleInterpolation(value))return;
            visited.add(value);
            const program=compilePublishedLiquid(value);
            if(program)expressions.set(value,program);
        } else if(Array.isArray(value)) value.forEach(compileValues);
        else if(value&&typeof value==='object') Object.values(value).forEach(compileValues);
    }
    walkBlockTree(layout.content, block => {
        const node = block as PageComponent;
        compileValues(node.props);
        for(const alternative of node.versions??[])compileValues(alternative.overrides.props);
        for (const version of ['default', ...(node.versions ?? []).map(entry => entry.id)]) {
            const effective = applyBlockVersion(node, version);
            const nodeKey = key(node.id, version);
            const rawForm=effective.props?.publicFormDraft;
            if(effective.type==='Form'&&rawForm){
                const parsed=publicFormDraftSchema.safeParse(rawForm);
                if(parsed.success)forms.push([nodeKey,{input:JSON.stringify(rawForm),form:parsed.data,
                    en:nativeFormDisplayCopy(parsed.data,'en'),ar:nativeFormDisplayCopy(parsed.data,'ar')}]);
            }
            const binding = effective.props?.binding;
            if (binding && typeof binding === 'object') {
                const projected = publicationListColumns(layout, effective, binding as Binding);
                if (!('source' in binding) || !binding.source) liveViewBindingSchema.parse(projected);
                const columns = projected.columnOrder;
                const row = effective.type === 'Repeater' ? compileRowInstructions(effective.children ?? []) : undefined;
                const shells = row && compileRowShells(effective.children ?? []);
                lists.push([nodeKey, {input: JSON.stringify(binding), ...(columns && {columns}), ...(row && {row}), ...(shells && {shells})}]);
            }
            const styles = effective.stylesData || effective.styles;
            const responsiveCss = styles ? buildResponsiveCSS(effective.id, styles) : '';
            const visibilityCss = buildVisibilityCSS(effective.id, effective.visibility);
            if (responsiveCss || visibilityCss) {
                nodes.push([nodeKey, {
                    type: effective.type, classification: classifyComponent(effective.type),
                    styleInput: styleInput(effective), responsiveCss, visibilityCss,
                }]);
            }
        }
    });
    return {version: 1, nodes, lists, forms, liquid:[...expressions]};
}

const indexes = new WeakMap<PublishedRenderPlan, {
    nodes: Map<string, Skeleton>;
    forms: Map<string, NonNullable<PublishedRenderPlan['forms']>[number][1]>;
    liquid: Map<string,PublishedLiquid>;
    lists: Map<string, PublishedRenderPlan['lists'][number][1]>;
}>();
function index(plan: PublishedRenderPlan) {
    let indexesForPlan = indexes.get(plan);
    if (!indexesForPlan) {
        indexesForPlan = {nodes: new Map(plan.nodes), lists: new Map(plan.lists), forms:new Map(plan.forms),liquid:new Map(plan.liquid)};
        indexes.set(plan, indexesForPlan);
    }
    return indexesForPlan;
}

export function publishedRowInstructions(plan: PublishedRenderPlan, node: PageComponent) {
    return index(plan).lists.get(key(node.id, node.props?._blockVersionId as string | undefined));
}

export function publishedRenderSkeleton(plan: PublishedRenderPlan | undefined, node: PageComponent) {
    if (!plan) return;
    const entry = index(plan).nodes.get(key(node.id, node.props?._blockVersionId as string | undefined));
    return entry?.type === node.type && entry.styleInput === styleInput(node) ? entry : undefined;
}

export function publishedFormSkeleton(plan:PublishedRenderPlan|undefined,node:PageComponent){
    const entry=plan&&index(plan).forms.get(key(node.id,node.props?._blockVersionId as string|undefined));
    if(entry?.input===JSON.stringify(node.props?.publicFormDraft))return entry;
}

export function publishedLiquidPrograms(plan:PublishedRenderPlan|undefined){return plan&&index(plan).liquid;}

export function publishedListBinding<T extends Binding>(plan: PublishedRenderPlan | undefined, version: string, layout: PageLayoutData, node: PageComponent, binding: T): {binding:T;compiled:boolean} {
    const entry = plan && index(plan).lists.get(key(node.id, version));
    if (!entry || entry.input !== JSON.stringify(binding)) return {binding: publicationListColumns(layout, node, binding), compiled: false};
    return {binding: entry.columns ? {...binding, columnOrder: entry.columns} : binding, compiled: true};
}
