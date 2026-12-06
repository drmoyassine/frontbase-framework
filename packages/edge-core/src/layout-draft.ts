import type { PageComponent, PageLayoutData } from './ssr/types.js';
import type { StylesData } from './ssr/components/lib/styles.js';
import { directoryLiquidField, institutionDetailFields, programDetailFields } from './directory/detail-fields.js';
import { isColumnSplit, moveLayoutNode } from './layout-move.js';
import { inlineTemplateSchema, inlineTemplateScopes, inlineTemplatePatch, inlineQueryId, listCountAlias, readInlineTemplate, detailBindingColumn, type DetailBindingColumns, type DetailBindingRole, type InlineTemplate, type ListCount } from './inline-template.js';

export type LayoutViewport = 'desktop' | 'tablet' | 'mobile';
export type LayoutStyle =
    | { property: 'horizontalAlign' | 'textAlign'; value: 'left' | 'center' | 'right' }
    | { property: 'fontWeight'; value: '400' | '700' }
    | { property: 'fontStyle'; value: 'normal' | 'italic' };
export type InlineEmphasis = { phrase: string; mark: 'bold' | 'italic'; prefix?: string; suffix?: string };
export type LayoutDraftOperation =
    | { kind: 'delete'; id: string }
    | { kind: 'move'; id: string; siblingId: string; placement: 'before' | 'after' }
    | { kind: 'resize'; id: string; viewport: LayoutViewport; width: number }
    | { kind: 'match'; id: string; viewport: LayoutViewport; width: number; offset: number }
    | { kind: 'text'; id: string; value: string }
    | { kind: 'compose'; id: string; parts: InlineTemplate }
    | { kind: 'variable'; id: string; position: 'before' | 'after'; path: string | null }
    | ({ kind: 'style'; id: string; viewport: LayoutViewport } & LayoutStyle)
    | ({ kind: 'emphasis'; id: string; enabled: boolean } & InlineEmphasis);

const tileTypes = new Set(['Container', 'Section', 'Row', 'Column', 'Flex', 'Stack', 'Box', 'Paper', 'Panel', 'Group', 'Gallery', 'Image', 'Embed']);
const textTypes = new Set(['Text', 'Heading', 'Paragraph']);
const textKey = (props: PageComponent['props']) => (['content', 'text', 'value'] as const)
    .find(key => typeof props?.[key] === 'string' && props[key]) ?? 'text';
const literalText = (node: PageComponent) => {
    if (node.binding || node.props?.binding || node.props?.recordBindings || node.props?.siteBindings) return undefined;
    const aliases = ['content','text','value'].map(key => node.props?.[key]).filter(value => value !== undefined && value !== '');
    if (aliases.length > 1 || aliases.some(value => typeof value !== 'string' || /\{[{%]/.test(value))) return undefined;
    return String(node.props?.[textKey(node.props)] ?? '');
};

export function inlineEmphasis(value: unknown): InlineEmphasis[] {
    if (!Array.isArray(value)) return [];
    return value.slice(0, 16).filter(item => item && typeof item.phrase === 'string' && item.phrase.trim() &&
        item.phrase.length <= 240 && (item.mark === 'bold' || item.mark === 'italic') &&
        [item.prefix, item.suffix].every(part => part === undefined || (typeof part === 'string' && part.length <= 40)))
        .map(({ phrase, mark, prefix, suffix }) => ({ phrase, mark, ...(prefix ? { prefix } : {}), ...(suffix ? { suffix } : {}) }));
}

export function layoutDraftTiles(layout: PageLayoutData, detailColumns?: DetailBindingColumns, includeDeleteOnly = false) {
    const scopes = inlineTemplateScopes(layout.content, detailColumns);
    const tiles: { id: string; elementId: string; parentId: string | null; siblingIndex: number; moveScope?: string; moveOnly?: true; deleteOnly?: true; columnEdge?: 'pane' | 'stack'; stackFor?: string; label: string; text: boolean;
        widths: Partial<Record<LayoutViewport, number>>; formatting: Partial<Record<LayoutViewport, Record<string, unknown>>>;
        emphasis: InlineEmphasis[]; editableText?: string; variables?: { before: string; after: string }; recordFields?: readonly string[];
        composition?: InlineTemplate; inlineQueries?: ListCount[]; detailRole?: DetailBindingRole }[] = [];
    const walk = (nodes: PageComponent[], parentId: string | null, scope?: 'program' | 'institution', moveScope = '$page', parent?: PageComponent) => {
        for (const [siblingIndex, node] of nodes.entries()) {
            const opaque = !!node.versions?.length || ['Repeater', 'DataTable', 'DataGrid'].includes(node.type);
            if (opaque && !includeDeleteOnly) continue;
            const props = node.props;
            const childScope = props?.directoryQuery || node.binding || props?.recordBindings || props?.tabKey
                ? node.id : moveScope;
            const columnEdge = isColumnSplit(parent) ? 'pane' : parent?.type === 'Column' ? 'stack' : undefined;
            const text = textTypes.has(node.type);
            const composition = readInlineTemplate(node);
            const query = (node.props?.directoryQuery as { queryId?: string } | undefined)?.queryId;
            const directoryScope = query === 'directory.program.detail' ? 'program' : query === 'directory.institution.detail' ? 'institution' : scope;
            const inlineScope = scopes.get(node.id);
            const customCss = node.stylesData?.stylingMode === 'css';
            const deleteOnly = opaque || !(tileTypes.has(node.type) || (text || composition) && !customCss);
            if (includeDeleteOnly || !deleteOnly) {
                const percent = (value: unknown) => /^\d+(\.\d+)?%$/.test(String(value)) ? Number(String(value).slice(0, -1)) : undefined;
                const overrides = node.stylesData?.viewportOverrides ?? node.styles?.viewportOverrides;
                const heading = node.children?.find(child => child.type === 'Heading')?.props;
                const formatting = (styles?: Record<string, unknown>) => Object.fromEntries(
                    ['horizontalAlign', 'textAlign', 'fontWeight', 'fontStyle', 'marginLeft', 'marginInlineStart', 'boxSizing'].filter(key => styles?.[key] !== undefined)
                        .map(key => [key, styles![key]]));
                tiles.push({
                    id: node.id, elementId: String(node.props?.anchor || node.id), parentId, siblingIndex, text,
                    ...(tileTypes.has(node.type) && { moveScope, columnEdge }),
                    ...((customCss || deleteOnly) && { moveOnly: true as const }),
                    ...(deleteOnly && { deleteOnly: true as const }),
                    ...(node.type === 'Column' && typeof props?._columnFor === 'string' && { stackFor: props._columnFor }),
                    label: String(node.props?._layerName || heading?.text || heading?.content || (node.type === 'Embed' && node.props?.title) || node.props?.anchor || node.type).slice(0, 80),
                    formatting: { desktop: formatting({ ...node.styles, ...node.stylesData?.values }),
                        tablet: formatting(overrides?.tablet), mobile: formatting(overrides?.mobile) },
                    emphasis: text ? inlineEmphasis(node.props?.inlineEmphasis) : [],
                    ...(!customCss && !deleteOnly && composition && { composition, inlineQueries: inlineScope?.queries, detailRole: inlineScope?.detailRole }),
                    ...(text ? { variables: { before: String(node.props?.inlineBefore ?? ''), after: String(node.props?.inlineAfter ?? '') },
                        ...(directoryScope ? {recordFields:inlineScope?.detailRole && detailColumns?.[inlineScope.detailRole] !== undefined
                            ? inlineScope.fields
                            : ['title','summary','body',...((node.props?.recordBindings as { relatedQuery?: string } | undefined)?.relatedQuery || directoryScope==='institution' ? institutionDetailFields : programDetailFields)]} : {}),
                        editableText: node.props?.inlineTemplate === undefined ? literalText(node) : undefined } : { recordFields: scopes.get(node.id)?.fields }),
                    widths: {
                        desktop: percent(node.stylesData?.values?.maxWidth ?? node.styles?.maxWidth),
                        tablet: percent(overrides?.tablet?.maxWidth),
                        mobile: percent(overrides?.mobile?.maxWidth),
                    },
                });
            }
            if (!opaque && node.children?.length) walk(node.children, node.id, directoryScope, childScope, node);
        }
    };
    walk(layout.content, null);
    return tiles;
}

/** Change layout and presentation without altering component identities or live bindings. */
export function applyLayoutDraftOperation<T extends PageLayoutData>(layout: T, operation: LayoutDraftOperation, detailColumns?: DetailBindingColumns): T | null {
    const tiles = layoutDraftTiles(layout, undefined, operation.kind === 'delete');
    const tile = tiles.find(candidate => candidate.id === operation.id);
    if (!tile) return null;
    if (operation.kind === 'delete') {
        if (tile.stackFor) return null;
        const remove = (nodes: PageComponent[]): PageComponent[] => nodes.flatMap(node =>
            node.id === tile.id ? [] : node.children ? [{ ...node, children: remove(node.children) }] : [node]);
        return { ...layout, content: remove(layout.content) };
    }
    if (tile.moveOnly && operation.kind !== 'move') return null;
    if (operation.kind === 'move') {
        const sibling = tiles.find(candidate => candidate.id === operation.siblingId);
        if (!sibling || sibling.id === tile.id) return null;
        if (sibling.parentId !== tile.parentId && (!sibling.columnEdge || tile.moveScope === undefined ||
            tile.moveScope !== sibling.moveScope || tile.columnEdge === 'pane')) return null;
        const content = moveLayoutNode(layout.content, tile.id, sibling.parentId ?? undefined,
            sibling.siblingIndex + (operation.placement === 'after' ? 1 : 0), {}, sibling.id);
        return content === null ? null : content === layout.content ? layout : { ...layout, content };
    } else if (operation.kind === 'resize') {
        if (tile.text || !Number.isFinite(operation.width) || operation.width < 1 || operation.width > 100) return null;
    } else if (operation.kind === 'match') {
        if (tile.text || !Number.isFinite(operation.width) || !Number.isFinite(operation.offset) ||
            operation.width < 1 || operation.offset < 0 || operation.width + operation.offset > 100.001) return null;
    } else if (operation.kind === 'text') {
        if (tile.editableText === undefined || operation.value.length > 12000 || /\{[{%]/.test(operation.value)) return null;
    } else if (operation.kind === 'compose') {
        if (!tile.composition || !inlineTemplateSchema.safeParse(operation.parts).success) return null;
        for (const part of operation.parts) if ('variable' in part) {
            const query = inlineQueryId(part.variable);
            const alias = listCountAlias(part.variable);
            if (query && !tile.inlineQueries?.some(candidate => candidate.id === query)
                || alias && !tile.inlineQueries?.some(candidate => candidate.alias === alias)
                || part.variable.startsWith('record.') && !tile.recordFields?.includes(part.variable.slice(7)) &&
                    !(tile.detailRole && detailColumns?.[tile.detailRole]?.includes(detailBindingColumn(part.variable) ?? ''))) return null;
        }
    } else if (operation.kind === 'variable') {
        const field = directoryLiquidField(`{{ ${operation.path} }}`);
        if (!tile.text || operation.path !== null && !/^(page|system)\.[a-zA-Z_][\w.]{0,100}$/.test(operation.path) &&
            !(field && tile.recordFields?.includes(field))) return null;
    } else if (operation.kind === 'style') {
        if (tile.text === (operation.property === 'horizontalAlign')) return null;
    } else if (!tile.text || !inlineEmphasis([operation]).length) return null;

    const change = (nodes: PageComponent[]): PageComponent[] => {
        const index = nodes.findIndex(node => node.id === tile.id);
        if (index < 0) return nodes.map(node => node.children ? { ...node, children: change(node.children) } : node);
        const result = nodes.slice();
        const node = result[index]!;
        if (operation.kind === 'text') {
            const props = { ...node.props };
            const key = textKey(props);
            props[key] = operation.value;
            result[index] = { ...node, props };
        } else if (operation.kind === 'compose') {
            result[index] = { ...node, props: { ...node.props, ...inlineTemplatePatch(node, operation.parts) } };
        } else if (operation.kind === 'variable') {
            const props = { ...node.props };
            const key = operation.position === 'before' ? 'inlineBefore' : 'inlineAfter';
            if (operation.path) props[key] = `{{ ${operation.path} }}`; else delete props[key];
            result[index] = { ...node, props };
        } else if (operation.kind === 'emphasis') {
            const { phrase, mark, prefix, suffix } = operation;
            const emphasis = inlineEmphasis(node.props?.inlineEmphasis).filter(item =>
                item.phrase !== phrase || item.mark !== mark || item.prefix !== prefix || item.suffix !== suffix);
            if (operation.enabled) emphasis.push({ phrase, mark, ...(prefix ? { prefix } : {}), ...(suffix ? { suffix } : {}) });
            result[index] = { ...node, props: { ...node.props, inlineEmphasis: emphasis.slice(-16) } };
        } else {
            const stylesData: StylesData = { stylingMode: 'visual', activeProperties: [], values: {}, ...node.stylesData };
            const size = operation.kind === 'resize' || operation.kind === 'match'
                ? { width: operation.width + '%', maxWidth: operation.width + '%', ...(operation.kind === 'match'
                    ? { boxSizing: 'border-box', horizontalAlign: 'start', marginInlineStart: operation.offset + '%', marginInlineEnd: 'auto' } : {}) }
                : { [operation.property]: operation.value, ...(operation.property === 'textAlign' && node.type === 'Text' &&
                    !node.stylesData?.values?.display && !node.styles?.display ? { display: 'block' } : {}) };
            const alignManually = operation.kind === 'style' && operation.property === 'horizontalAlign';
            const withStyle = (previous?: Record<string, unknown>) => {
                const values = { ...previous };
                if (alignManually || operation.kind === 'match') {
                    delete values.marginLeft; delete values.marginRight;
                    delete values.marginInlineStart; delete values.marginInlineEnd;
                }
                return { ...values, ...size };
            };
            if (operation.viewport === 'desktop') {
                stylesData.values = withStyle(stylesData.values);
                stylesData.activeProperties = [...new Set([...(stylesData.activeProperties ?? []), ...Object.keys(size)])];
            } else {
                const overrides = stylesData.viewportOverrides ?? node.styles?.viewportOverrides ?? {};
                stylesData.viewportOverrides = { ...overrides, [operation.viewport]: withStyle(overrides[operation.viewport]) };
            }
            // Creating stylesData must not shadow legacy breakpoint overrides.
            stylesData.viewportOverrides ??= node.styles?.viewportOverrides;
            result[index] = { ...node, stylesData };
        }
        return result;
    };
    return { ...layout, content: change(layout.content) };
}
