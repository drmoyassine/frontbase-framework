import { useLayoutEffect, useRef, useState } from 'react';
import { Highlighter, List, ListOrdered, Redo2, Undo2 } from 'lucide-react';
import { DOMSerializer, Fragment, Schema, Slice, type Node as DocNode } from '@tiptap/pm/model';
import { baseKeymap, toggleMark } from '@tiptap/pm/commands';
import { history, undo, redo, undoDepth, redoDepth } from '@tiptap/pm/history';
import { keymap } from '@tiptap/pm/keymap';
import { EditorState, TextSelection, type Command } from '@tiptap/pm/state';
import { EditorView } from '@tiptap/pm/view';
import { Button } from '@/components/ui/button';
import type { PromptSection } from './promptSections';

// A flat, text-only prompt format. Never interpret user HTML or store HTML in the profile.
const schema = new Schema({
    nodes: {
        doc: {content: 'block+'},
        paragraph: {group: 'block', content: 'text*', toDOM: () => ['p', 0]},
        heading: {group: 'block', attrs: {level: {default: 2}}, content: 'text*', toDOM: node => ['h' + node.attrs.level, 0]},
        bullets: {group: 'block', content: 'item+', toDOM: () => ['ul', 0]},
        numbers: {group: 'block', content: 'item+', attrs: {start: {default: 1}}, toDOM: node => ['ol', {start:node.attrs.start}, 0]},
        item: {content: 'text*', toDOM: () => ['li', 0]},
        text: {group: 'inline'},
    },
    marks: { highlight: {toDOM: () => ['mark', 0]} },
});

type Format = 'paragraph' | 'bullets' | 'numbers' | `h${number}`;
type Line = {format: Format; content: Fragment; start?: number; pos?: number};
const isList = (f: Format) => f === 'numbers' || f === 'bullets';
const highlight = schema.marks.highlight;

function parseLine(line: string): Line {
    const prefix = /^(?:(#{1,6}) |(-) |(\d{1,8})\. )/.exec(line);
    const format: Format = prefix?.[1] ? `h${prefix[1].length}` : prefix?.[2] ? 'bullets' : prefix?.[3] ? 'numbers' : 'paragraph';
    const content = line.slice(prefix?.[0].length ?? 0).split(/==([^=\n]+)==/g).flatMap((text, i) =>
        text ? [schema.text(text, i % 2 ? [highlight.create()] : [])] : []);
    return {format, content: Fragment.from(content), start: prefix?.[3] ? Number(prefix[3]) : undefined};
}

function documentFrom(lines: Line[]) {
    const blocks: DocNode[] = [];
    for (let i=0; i<lines.length; i++) {
        const {format, content, start} = lines[i];
        if (isList(format)) {
            const items = [schema.node('item', null, content)];
            while (lines[i+1]?.format === format) items.push(schema.node('item', null, lines[++i].content));
            blocks.push(schema.node(format, format === 'numbers' ? {start:start ?? 1} : null, items));
        } else {
            blocks.push(format === 'paragraph' ? schema.node('paragraph', null, content)
                : schema.node('heading', {level:Number(format.slice(1))}, content));
        }
    }
    return schema.node('doc', null, blocks);
}

function linesOf(doc: DocNode) {
    const lines: Line[] = [];
    doc.descendants((node, pos, parent, index) => {
        if (!node.isTextblock) return true;
        const format: Format = node.type.name === 'heading' ? `h${node.attrs.level}`
            : node.type.name === 'item' ? parent!.type.name as Format : 'paragraph';
        lines.push({format, pos:pos+1, content:node.content, start:format === 'numbers' ? parent!.attrs.start + index : undefined});
        return false;
    });
    return lines;
}

export function promptText(doc: DocNode) {
    return linesOf(doc).map(({format, content, start}) => {
        let text = format === 'bullets' ? '- ' : format === 'numbers' ? start + '. '
            : format === 'paragraph' ? '' : '#'.repeat(Number(format.slice(1))) + ' ';
        content.forEach(node => { text += highlight.isInSet(node.marks) ? '==' + node.text + '==' : node.text; });
        return text;
    }).join('\n');
}
export function promptDoc(text: string) {
    return documentFrom(text.split('\n').map(parseLine));
}

// Apply to whole lines. Preserve both ends of the selection when list wrappers change.
export function formatLines(format: Format): Command {
    return (state, dispatch) => {
        // Select All includes the document boundaries, outside every text block.
        const lines = linesOf(state.doc);
        const lastLine = lines[lines.length-1];
        const clamp = (pos:number) => Math.min(lastLine.pos! + lastLine.content.size, Math.max(lines[0].pos!, pos));
        const {anchor, head} = state.selection;
        const from = clamp(state.selection.from), to = clamp(state.selection.to);
        const find = (pos:number) => lines.findIndex(row => row.pos! <= pos && pos <= row.pos! + row.content.size);
        const first = find(from), last = find(to);
        if (first < 0 || last < 0) return false;
        const end = last > first && to === lines[last].pos ? last - 1 : last;
        const turnOff = isList(format) && lines.slice(first,end+1).every(row => row.format === format);
        const doc = documentFrom(lines.map((row,i) => i < first || i > end ? row :
            { content: row.content, format: turnOff ? 'paragraph' : format }));
        const updated = linesOf(doc);
        const move = (pos:number) => updated[find(pos)].pos! + pos - lines[find(pos)].pos!;
        const tr = state.tr.replaceWith(0, state.doc.content.size, doc.content);
        dispatch?.(tr.setSelection(TextSelection.create(tr.doc,move(clamp(anchor)),move(clamp(head)))).scrollIntoView());
        return true;
    };
}

const style = 'whitespace-pre-wrap break-words text-sm text-foreground leading-relaxed [&_p]:min-h-[1.5em] [&_ol]:list-decimal [&_ul]:list-disc [&_ol]:pl-6 [&_ul]:pl-6 [&_mark]:bg-yellow-200 [&_mark]:text-slate-950 [&_mark]:rounded-sm [&_h1]:text-xl [&_h2]:text-lg [&_h3]:text-base [&_h5]:text-xs [&_h6]:text-xs [&_h6]:uppercase [&_:is(h1,h2,h3,h4,h5,h6)]:font-semibold';
const exitBlock: Command = (state, dispatch) => {
    const {empty,$from} = state.selection;
    if (!empty || $from.parentOffset || $from.parent.type.name === 'paragraph') return false;
    return formatLines('paragraph')(state, dispatch);
};
const shortcuts = keymap({
    'Mod-z':undo, 'Mod-y':redo, 'Shift-Mod-z':redo, 'Mod-Shift-h':toggleMark(highlight),
    'Mod-Shift-7':formatLines('numbers'), 'Mod-Shift-8':formatLines('bullets'),
    Enter: (state, dispatch) => !state.selection.$from.parent.content.size && exitBlock(state, dispatch),
    Backspace:exitBlock,
});

export function PromptPreview({sections}: {sections:PromptSection[]}) {
    return <div aria-label="Prompt preview" role="region" className="space-y-5 rounded-lg border bg-background p-4">
        {sections.map(section => <section key={section.id}>
            <h2 className="mb-2 break-words text-lg font-semibold tracking-tight">{section.title.trim() || 'Untitled'}</h2>
            <PreviewBody text={section.text}/>
        </section>)}
    </div>;
}
function PreviewBody({text}: {text:string}) {
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        ref.current?.replaceChildren(DOMSerializer.fromSchema(schema).serializeFragment(promptDoc(text).content));
    }, [text]);
    return <div ref={ref} className={style}/>;
}

export function RichInstructions({value,onChange}: {value:string;onChange:(text:string)=>void}) {
    const mount = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView | null>(null);
    const [state, setState] = useState(() => EditorState.create({
        doc:promptDoc(value), plugins:[history(), shortcuts, keymap(baseKeymap)],
    }));
    const update = useRef(onChange);
    update.current = onChange;
    // A block or revision change remounts the editor. Keep its cursor and undo stack
    // across ordinary updates without reparsing a half-written line.
    useLayoutEffect(() => {
        const editor = new EditorView(mount.current!, {
            state,
            attributes:{ role:'textbox', 'aria-label':'System prompt', 'aria-multiline':'true', 'aria-required':'true',
                class:style + ' min-h-32 max-h-96 overflow-y-auto p-3 outline-none [overflow-wrap:anywhere]' },
            handleDrop: () => true,
            handlePaste(target, event) {
                const text = event.clipboardData?.getData('text/plain');
                if (text) {
                    if (text.includes('\n')) {
                        const doc = promptDoc(text.replace(/\r\n/g, '\n'));
                        target.dispatch(target.state.tr.replaceSelection(Slice.maxOpen(doc.content)).scrollIntoView());
                    }
                    else target.dispatch(target.state.tr.insertText(text).scrollIntoView());
                }
                return true;
            },
            dispatchTransaction(tr) {
                const next = this.state.apply(tr);
                this.updateState(next);
                setState(next);
                if (tr.docChanged) update.current(promptText(next.doc));
            },
        });
        view.current = editor;
        return () => { editor.destroy(); view.current = null; };
    }, []);
    const { $from, from, to, empty } = state.selection;
    const active = linesOf(state.doc).find(row => row.pos === $from.start())?.format ?? 'paragraph';
    const marked = empty ? !!highlight.isInSet(state.storedMarks ?? $from.marks()) : state.doc.rangeHasMark(from,to,highlight);
    function run(command: Command) {
        const editor = view.current;
        if (!editor) return;
        command(editor.state, editor.dispatch, editor);
        editor.focus();
    }
    function action(name:string, Icon:typeof List, command:Command, pressed?:boolean, disabled=false) {
        return <Button variant="ghost" size="icon" type="button" className="size-8 aria-pressed:bg-accent aria-pressed:text-accent-foreground"
            aria-label={name} aria-pressed={pressed} title={name} disabled={disabled}
            onMouseDown={event => event.preventDefault()} onClick={() => run(command)}><Icon /></Button>;
    }
    return <div className="overflow-hidden rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring">
        <div role="group" aria-label="Format instructions" className="flex flex-wrap items-center gap-0.5 border-b bg-muted/30 p-1">
            <label>
                <span className="sr-only">Text style</span>
                <select value={isList(active) ? 'list' : active} onChange={event=>run(formatLines(event.target.value as Format))}
                    className="h-8 rounded border-0 bg-background px-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                    {isList(active) && <option value="list" disabled>List item</option>}
                    <option value="paragraph">Paragraph</option>
                    {[1,2,3,4,5,6].map(n=><option key={n} value={'h'+n}>Heading {n}</option>)}
                </select>
            </label>
            <span aria-hidden="true" className="mx-1 h-5 border-r"/>
            {action('Bulleted list',List,formatLines('bullets'),active === 'bullets')}
            {action('Numbered list',ListOrdered,formatLines('numbers'),active === 'numbers')}
            {action('Highlight',Highlighter,toggleMark(highlight),marked)}
            <div className="ml-auto flex">
                {action('Undo',Undo2,undo,undefined,!undoDepth(state))}
                {action('Redo',Redo2,redo,undefined,!redoDepth(state))}
            </div>
        </div>
        <div ref={mount}/>
    </div>;
}
