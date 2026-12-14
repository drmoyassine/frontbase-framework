import { useId, useRef, useState, type ReactNode } from 'react';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { PROMPT_SECTION_BREAK, PROMPT_SECTION_LIMIT, PROMPT_SECTION_TITLE_MAX, WORKSPACE_PROMPT_MAX, WORKSPACE_PROMPT_STARTERS } from '@frontbase/agent/control-plane';
import { ArrowDown, ArrowUp, ChevronDown, Copy, Eye, GripVertical, Pencil, Plus, Scissors, Trash2, X } from 'lucide-react';
import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
    AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { PromptSection } from './promptSections';

const starters = [
    ...WORKSPACE_PROMPT_STARTERS,
    { title: 'Business Knowledge', text: 'Our team publishes school profiles and admissions guides.' },
    { title: 'Example', text: 'User: Which page should I edit?\nAssistant: What would you like to change on your site?' },
    { title: 'Custom Instructions', text: '' },
];

function SectionRow({ section, index, selected, only, onSelect, children }: {
    section: PromptSection; index: number; selected: boolean; only: boolean; onSelect: () => void; children: ReactNode;
}) {
    const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
        useSortable({ id: section.id, disabled: only });
    const name = section.title.trim() || 'Untitled';
    const area = useId();
    return <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }}
        className={cn('relative min-w-0 rounded-lg border bg-background motion-reduce:!transition-none',
            selected ? 'border-primary/50' : 'hover:border-primary/30',
            isDragging && 'z-10 shadow-md ring-2 ring-ring')}>
        <div className="flex items-center gap-1 px-1">
            <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} disabled={only}
                aria-label={'Reorder ' + name} title="Drag or press Space, use arrow keys, then press Space again"
                className="flex size-9 shrink-0 touch-none select-none items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring enabled:cursor-grab disabled:opacity-30 [&:active]:cursor-grabbing [@media(pointer:coarse)]:size-11">
                <GripVertical className="size-4" />
            </button>
            <button type="button" aria-expanded={selected} aria-controls={area} aria-label={name} onClick={onSelect}
                className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded py-2 pr-2 text-left text-sm focus-visible:ring-2 focus-visible:ring-ring">
                <span className="text-xs tabular-nums text-muted-foreground" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium">{name}</span>
                    {!selected && <span className="block truncate text-xs text-muted-foreground">{section.text.trim() || 'Empty instructions'}</span>}
                </span>
                <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground', selected && 'rotate-180')} />
            </button>
        </div>
        <div id={area} hidden={!selected}>{selected && children}</div>
    </li>;
}

export function PromptSectionsEditor({ sections, prompt, error, onChange, capabilities }: {
    sections: PromptSection[]; prompt: string; error: string; onChange: (sections: PromptSection[]) => void;
    capabilities?: ReactNode;
}) {
    const [selected, setSelected] = useState<number | null>(sections[0].id);
    const [preview, setPreview] = useState(false);
    const [choosing, setChoosing] = useState(false);
    const [announcement, setAnnouncement] = useState('');
    const choices = useId();
    const nextId = useRef(Math.max(...sections.map(s => s.id)) + 1);
    const title = useRef<HTMLInputElement>(null);
    const body = useRef<HTMLTextAreaElement>(null);
    const list = useRef<HTMLOListElement>(null);
    const up = useRef<HTMLButtonElement>(null);
    const down = useRef<HTMLButtonElement>(null);
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
    const count = sections.length;
    const index = sections.findIndex(section => section.id === selected);
    const current = sections[index];
    const full = count >= PROMPT_SECTION_LIMIT;
    function patch(change: Partial<Pick<PromptSection, 'title' | 'text'>>) {
        setAnnouncement('');
        onChange(sections.map(section => section.id === selected ? { ...section, ...change } : section));
    }
    function insert(starter: Pick<PromptSection, 'title' | 'text'>, position = count, previous = sections) {
        const added = { ...starter, id: nextId.current++ };
        const next = [...previous];
        next.splice(position, 0, added);
        onChange(next);
        setSelected(added.id);
        setChoosing(false);
        setAnnouncement('');
        requestAnimationFrame(() => {
            list.current?.children[position]?.scrollIntoView?.({ block: 'nearest' });
            title.current?.focus();
            title.current?.select();
        });
    }
    function split() {
        if (!body.current) return;
        const { value, selectionStart } = body.current;
        const before = value.slice(0, selectionStart);
        const after = value.slice(selectionStart);
        if (!before.trim() || !after.trim()) {
            setAnnouncement('Place the cursor between two parts of the section to split it.');
            body.current.focus();
            return;
        }
        // Reuse up to one blank line at the cursor, keeping any extra spacing.
        const left = before.endsWith(PROMPT_SECTION_BREAK) ? 2 : before.endsWith('\n') ? 1 : 0;
        const right = Math.min(2 - left, after.match(/^\n{0,2}/)![0].length);
        const next = [...sections];
        next[index] = { ...current, text: before.slice(0, before.length - left) };
        insert({ title: 'Section ' + (count + 1), text: after.slice(right) }, index + 1, next);
    }
    function duplicate() {
        const name = current.title.trim() || 'Untitled';
        insert({ title: name.slice(0, PROMPT_SECTION_TITLE_MAX - 5) + ' copy', text: current.text }, index + 1);
    }
    function move(from: number, to: number, viaButton = false) {
        if (from < 0 || to < 0 || to >= count || from === to) return;
        onChange(arrayMove(sections, from, to));
        setAnnouncement(sections[from].title + ' moved to position ' + (to + 1) + ' of ' + count + '.');
        requestAnimationFrame(() => {
            list.current?.children[to]?.scrollIntoView?.({ block: 'nearest' });
            if (viaButton && (to === 0 || to === count - 1)) (to === 0 ? down : up).current?.focus();
        });
    }
    function remove() {
        const next = sections.filter(section => section.id !== selected);
        onChange(next);
        setSelected(next[Math.min(index, next.length - 1)].id);
        setAnnouncement('Section removed.');
        requestAnimationFrame(() => title.current?.focus());
    }

    const editor = current && <div className="space-y-2 px-3 pb-3">
        <label className="block text-xs text-muted-foreground">Block title
            <Input aria-label="Section title" maxLength={PROMPT_SECTION_TITLE_MAX} required ref={title}
                value={current.title} onChange={event => patch({ title: event.target.value })}
                className="mt-1 h-9 font-medium text-foreground" placeholder="Section title" />
        </label>
        <label className="block text-xs text-muted-foreground">Instructions
            <Textarea ref={body} aria-label="System prompt" name="systemPrompt" required rows={5}
                placeholder="Write instructions for this section…" className="mt-1 min-h-28 leading-relaxed text-foreground"
                value={current.text} onChange={event => patch({ text: event.target.value })} />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
            <span>{current.text.length.toLocaleString()} characters</span>
            <Button type="button" size="sm" variant="ghost" className="gap-1 px-2 text-xs" disabled={full}
                onClick={split}><Scissors />Split at cursor</Button>
        </div>
        <div className="flex flex-wrap items-center gap-1 border-t pt-2">
            <Button type="button" variant="outline" size="icon" className="size-9" aria-label="Move section up"
                ref={up} title="Move section up" disabled={index === 0} onClick={() => move(index, index - 1, true)}><ArrowUp /></Button>
            <Button type="button" variant="outline" size="icon" className="size-9" aria-label="Move section down"
                ref={down} title="Move section down" disabled={index === count - 1} onClick={() => move(index, index + 1, true)}><ArrowDown /></Button>
            <Button type="button" variant="ghost" size="icon" className="size-9" aria-label="Duplicate section"
                title="Duplicate section" disabled={full} onClick={duplicate}><Copy /></Button>
            <AlertDialog>
                <AlertDialogTrigger asChild>
                    <Button type="button" variant="ghost" size="icon" className="ml-auto size-9 text-muted-foreground hover:text-destructive"
                        aria-label="Delete section" title="Delete section" disabled={count === 1}><Trash2 /></Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle className="break-words">Delete “{current.title.trim() || 'Untitled'}”?</AlertDialogTitle>
                        <AlertDialogDescription>This removes the section and its instructions from your edits.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={remove}>Delete section</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    </div>;

    return <section aria-label="Prompt sections" className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium">Prompt blocks</span>
            <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => { setChoosing(false); setPreview(!preview); }}>
                    {preview ? <><Pencil />Edit sections</> : <><Eye />Preview prompt</>}
                </Button>
                {!preview && <Button type="button" variant="outline" size="sm" disabled={full} onClick={() => setChoosing(!choosing)}
                    aria-expanded={choosing} aria-controls={choices} title={full ? 'Section limit reached' : undefined}>
                    {choosing ? <><X />Close</> : <><Plus />Add block</>}
                </Button>}
            </div>
        </div>
        {preview ? <Textarea aria-label="Assembled system prompt" className="min-h-64 font-mono leading-relaxed"
            readOnly rows={10} value={prompt} /> : <>
            <div id={choices} hidden={!choosing} className="space-y-2 rounded-lg border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">Choose a starting point. You can edit the title and instructions.</p>
                <div className="flex flex-wrap gap-2">
                    {starters.map(starter => <Button key={starter.title} type="button" variant="outline" size="sm"
                        onClick={() => insert(starter)}>{starter.title}</Button>)}
                </div>
            </div>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
                if (over) move(sections.findIndex(s => s.id === active.id), sections.findIndex(s => s.id === over.id));
            }}>
                <SortableContext items={sections} strategy={verticalListSortingStrategy}>
                    <ol ref={list} aria-label="Section order" className="space-y-2">
                        {sections.map((section, i) => <SectionRow key={section.id} section={section} index={i}
                            only={count === 1} selected={section.id === selected}
                            onSelect={() => {
                                setSelected(section.id === selected ? null : section.id);
                                setChoosing(false);
                                setAnnouncement('');
                            }}>{editor}</SectionRow>)}
                    </ol>
                </SortableContext>
            </DndContext>
        </>}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>Titles stay in the editor. A blank line separates each instruction block.</span>
            <span className={cn('tabular-nums', prompt.length > WORKSPACE_PROMPT_MAX && 'text-destructive')}>
                {prompt.length.toLocaleString()} / {WORKSPACE_PROMPT_MAX.toLocaleString()} characters
            </span>
        </div>
        <p role="status" className="text-xs text-muted-foreground empty:hidden break-words">{announcement}</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!preview && capabilities}
    </section>;
}
