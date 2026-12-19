import {compileInterpolation, type CompiledInterpolation} from '../liquid-core/sync.js';
import {renderLayoutComponent} from './layoutRenderer.js';
import {renderStaticComponent} from './components/static.js';
import type {PageComponent} from './types.js';

// A single ID hole followed by a content hole. The latter is exclusively
// escaped text, a child range, or one escaped value in a split badge.
export type RowShell = [slot: 'children' | 'text' | 'badges', field: string, head: string, middle: string, tail: string];
export type LinkedShell = {parts: RowShell; interpolation?: CompiledInterpolation};
const idMarker = 'FBROWIDPLACEHOLDER';
const bodyMarker = 'FBROWBODYPLACEHOLDER';
const textTypes = new Set(['Text','Heading','Paragraph']);
const verified = new WeakMap<RowShell, string>();

function shape(node: PageComponent) {
    const props = node.props ?? {};
    const container = node.type === 'Container';
    const badges = node.type === 'Badge' && props.splitValues === true;
    if (!container && !badges && !textTypes.has(node.type)) return;
    if (node.styles?.viewportOverrides || props.anchor || props.actionBindings) return;
    if (!container && (node.children?.length || typeof props.text !== 'string' ||
        props.content !== undefined || props.value !== undefined || props.label !== undefined)) return;
    // Keep rich text, navigation, and all dynamic styles/attributes on the
    // ordinary renderer. A localized label is itself an input, never markup.
    for (const [key,value] of Object.entries(props)) {
        if (key.startsWith('inline') || key === 'href' || key === 'pageUrl') return;
        if (key !== 'text' && typeof value === 'string' && (value.includes('{{') || value.includes('{%'))) return;
    }
    const {text, ...fixed} = props;
    if (container && text !== undefined) return;
    const slot = container ? 'children' : badges ? 'badges' : 'text';
    const field = typeof text === 'string' && (text.includes('{{') || text.includes('{%'))
        ? /^\{\{\s*record\.([a-zA-Z_$][\w$-]*)\s*\}\}$/.exec(text)?.[1] : '';
    if (field === undefined || field.length > 128) return;
    return {slot, field, fixed} as const;
}

function build(node: PageComponent, input: NonNullable<ReturnType<typeof shape>>): RowShell | undefined {
    const {slot,field,fixed} = input;
    if (field && !compileInterpolation('{{ record.' + field + ' }}')) return;
    const props = {...fixed, ...(node.styles && {style:node.styles})};
    const html = slot === 'children'
        ? renderLayoutComponent(node.type,idMarker,props,node.styles ?? {},bodyMarker)
        : renderStaticComponent(node.type,idMarker,{...props, text:bodyMarker, ...(slot === 'badges' && {splitValues:false})},'');
    const [head,rest,...extra] = html.split(idMarker);
    if (html.length > 8192 || extra.length || !rest || head!.includes(bodyMarker)) return;
    const parts = rest.split(bodyMarker);
    if (parts.length !== 2) return;
    return [slot,field,head!,parts[0]!,parts[1]!];
}

export function compileRowShells(children: PageComponent[]): (RowShell | null)[] | undefined {
    const shells: (RowShell | null)[] = [];
    let size = 0;
    function visit(node: PageComponent) {
        const input = size < 65536 && shape(node);
        const shell = input && build(node,input);
        if (shell) size += JSON.stringify(shell).length;
        shells.push(shell || null);
        node.children?.forEach(visit);
    }
    children.forEach(visit);
    return size > 0 && size <= 65536 ? shells : undefined;
}

// Publication hashes protect storage. Independently attest the markup against
// the current renderer before use, including plans passed directly to renderPage.
// Only frozen arrays of scalars can reuse validation. No row or label is retained.
export function linkRowShell(parts: RowShell, node: PageComponent): LinkedShell | undefined {
    const input = shape(node);
    if (!input || input.slot !== parts[0] || input.field !== parts[1]) return;
    const signature = JSON.stringify([node.type,input.fixed,node.styles]);
    if (verified.get(parts) !== signature) {
        const expected = build(node,input);
        if (!expected || expected.length !== parts.length || expected.some((s,i)=>s!==parts[i])) return;
        if (Object.isFrozen(parts)) verified.set(parts,signature);
    }
    return {parts, interpolation: input.field ? [{alternatives:[{path:['record',input.field]}]}] : undefined};
}
