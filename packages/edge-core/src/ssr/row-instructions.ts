import {linkRowShell, type LinkedShell, type RowShell} from './row-shell.js';
import {conditionUsesClient, parseCondition, type Condition} from '../conditions.js';
import type {PageComponent} from './types.js';

// Preorder offsets are also the cloneBlockTree ID ordinals. A hidden subtree
// consumes no render budget and still reserves every one of its instance IDs.
export type RowInstruction = [end: number, resolveProps: boolean];
export type LinkedRowNode = {
    source: PageComponent;
    end: number;
    resolveProps: boolean;
    condition: Condition | null;
    shell?: LinkedShell;
};

const rowTypes = new Set(['Container','Heading','Text','Paragraph','Image','Link','Badge','Divider','Spacer']);
const special = new Set(['binding','directoryBrowsing','templateHero','templateSearch','templateMenu','__proto__']);

// Use the normal clone path whenever a reference could need internal remapping.
// Nested objects (including action bindings) and versions also use that path.
function safeScalars(values: Record<string,unknown> | undefined): boolean {
    if (!values) return true;
    for (const key of Object.keys(values)) {
        const value = values[key];
        if (value !== null && typeof value === 'object' || special.has(key)) return false;
        if (typeof value === 'string' && (/(?:componentId|elementId|targetId|parentId|sourceId)$/i.test(key)
            || (key === 'href' || key === 'target' || key === 'selector') && value.startsWith('#'))) return false;
    }
    return true;
}

function dynamicProps(props: PageComponent['props']): boolean {
    return !!props && (typeof props.href === 'string' || typeof props.pageUrl === 'string'
        || Object.values(props).some(value => typeof value === 'string' && (value.includes('{{') || value.includes('{%'))));
}

function eligible(node: PageComponent): boolean {
    return rowTypes.has(node.type) && !node.versions?.length && !node.binding && !node.stylesData
        && !node.visibility && safeScalars(node.props) && safeScalars(node.styles)
        && !conditionUsesClient(node.visibilityCondition);
}

export function compileRowInstructions(children: PageComponent[]): RowInstruction[] | undefined {
    const code: RowInstruction[] = [];
    function emit(node: PageComponent): boolean {
        if (code.length >= 512 || !eligible(node)) return false;
        const step: RowInstruction = [0, dynamicProps(node.props)];
        code.push(step);
        if (node.children && !node.children.every(emit)) return false;
        step[0] = code.length;
        return true;
    }
    return children.length && children.every(emit) ? code : undefined;
}

// Link once per request against the actual localized tree. Never retain row
// values, language, navigation or visibility decisions in a published plan.
export function linkRowInstructions(code: RowInstruction[], children: PageComponent[], shells?: (RowShell | null)[]): LinkedRowNode[] | undefined {
    const nodes: LinkedRowNode[] = [];
    const ids = new Set<string>();
    function link(source: PageComponent): boolean {
        const step = code[nodes.length];
        if (!step || !eligible(source) || ids.has(source.id)) return false;
        ids.add(source.id);
        const [end, resolveProps] = step;
        if (!resolveProps && dynamicProps(source.props)) return false;
        const condition = source.visibilityCondition ? parseCondition(source.visibilityCondition) : null;
        if (source.visibilityCondition && !condition) return false;
        const parts = shells?.[nodes.length];
        nodes.push({source,end,resolveProps,condition, shell: parts ? linkRowShell(parts, source) : undefined});
        return (!source.children || source.children.every(link)) && end === nodes.length;
    }
    return children.every(link) && nodes.length === code.length ? nodes : undefined;
}
