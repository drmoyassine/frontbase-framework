import {Parser, TagToken, Tokenizer, TokenKind, version, type Template, type TopLevelToken} from 'liquidjs';
import {liquid} from './liquid.js';

type TokenInstruction = [kind: number, begin: number, end: number, left: number, right: number];
export type PublishedLiquid = {engine: string; tokens: TokenInstruction[]};

/** Persist only source offsets and whitespace decisions. LiquidJS still owns all tag and filter semantics. */
export function compilePublishedLiquid(source: string): PublishedLiquid | undefined {
    try {
        const tokens = new Tokenizer(source, liquid.options.operators).readTopLevelTokens(liquid.options);
        const instructions: TokenInstruction[] = tokens.map(token => [
            token.kind, token.begin, token.end, Number(token.trimLeft), Number(token.trimRight),
        ]);
        new Parser(liquid).parseTokens(tokens);
        return {engine: version, tokens: instructions};
    } catch {
        // Preserve the established literal fallback for invalid legacy or plain authored text.
        return undefined;
    }
}

const linked = new WeakMap<PublishedLiquid, {source: string; templates: Template[]}>();
let constructors: {
    html: new (source: string, begin: number, end: number) => TopLevelToken;
    output: new (source: string, begin: number, end: number, options: typeof liquid.options) => TopLevelToken;
} | undefined;

export function linkPublishedLiquid(source: string, program: PublishedLiquid): Template[] | undefined {
    const cached = linked.get(program);
    if (cached?.source === source) return cached.templates;
    if (program.engine !== version) {
        // Pages published before the 10.30 upgrade retain their original Liquid source.
        // Reparse that source once with the current engine rather than interpret old tokens.
        if (program.engine !== '10.27.1' && program.engine !== '10.27.0') return;
        try {
            const templates = liquid.parse(source);
            linked.set(program, {source, templates});
            return templates;
        } catch {
            return;
        }
    }
    const samples = () => new Tokenizer('x{{ x }}').readTopLevelTokens(liquid.options);
    if (!constructors) {
        const [html, output] = samples();
        constructors = {
            html: html!.constructor as NonNullable<typeof constructors>['html'],
            output: output!.constructor as NonNullable<typeof constructors>['output'],
        };
    }
    let previous = 0;
    const tokens: TopLevelToken[] = [];
    for (const [kind, start, end, left, right] of program.tokens) {
        if (start !== previous || end <= start || end > source.length) return;
        previous = end;
        const token = kind === TokenKind.HTML ? new constructors.html(source, start, end)
            : kind === TokenKind.Output ? new constructors.output(source, start, end, liquid.options)
            : kind === TokenKind.Tag ? new TagToken(source, start, end, liquid.options) : undefined;
        if (!token) return;
        if (kind === TokenKind.HTML) Object.assign(token, {trimLeft: left, trimRight: right});
        else if (left !== Number(token.trimLeft) || right !== Number(token.trimRight)) return;
        tokens.push(token);
    }
    if (previous !== source.length) return;
    const templates = new Parser(liquid).parseTokens(tokens);
    linked.set(program, {source,templates});
    return templates;
}
