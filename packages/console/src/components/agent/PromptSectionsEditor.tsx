import { lazy, Suspense, useId, useRef, useState, type ReactNode } from 'react';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { PROMPT_SECTION_LIMIT, PROMPT_SECTION_TITLE_MAX, WORKSPACE_PROMPT_MAX, WORKSPACE_PROMPT_STARTERS } from '@frontbase/agent/control-plane';
import { ArrowDown, ArrowUp, ChevronDown, Copy, Eye, GripVertical, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
    AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { PromptSection } from './promptSections';

const RichInstructions = lazy(() => import('./PromptRichText').then(m => ({default:m.RichInstructions})));
const PromptPreview = lazy(() => import('./PromptRichText').then(m => ({default:m.PromptPreview})));

const starters = [
    ...WORKSPACE_PROMPT_STARTERS,
    { title: 'Business Knowledge', text: 'Our team handles requests Monday through Friday.' },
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

export function PromptSectionsEditor({ sections, prompt, error, onChange, capabilities, maxLength = WORKSPACE_PROMPT_MAX, presets = starters }: {
    sections: PromptSection[]; prompt: string; error: string; onChange: (sections: PromptSection[]) => void;
    capabilities?: ReactNode; maxLength?: number; presets?: typeof starters;
}) {
    const [selected, setSelected] = useState<number | null>(sections[0].id);
    const [preview, setPreview] = useState(false);
    const [choosing, setChoosing] = useState(false);
    const [announcement, setAnnouncement] = useState('');
    const choices = useId();
    const nextId = useRef(Math.max(...sections.map(s => s.id)) + 1);
    const title = useRef<HTMLInputElement>(null);
    const [source, setSource] = useState(false);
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
    function insert(starter: Pick<PromptSection, 'title' | 'text'>, position = count) {
        const added = { ...starter, id: nextId.current++ };
        const next = [...sections];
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
        <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Instructions</span>
            <Button variant="ghost" type="button" size="sm" className="h-7 text-xs" onClick={() => setSource(!source)}>
                {source ? 'Visual editor' : 'Edit source'}
            </Button>
        </div>
        {source ? <Textarea aria-label="System prompt source" name="systemPrompt" required rows={5}
            className="min-h-32 font-mono leading-relaxed" value={current.text}
            onChange={event => patch({ text: event.target.value })} /> :
            <Suspense fallback={<p role="status">Loading editor…</p>}>
                <RichInstructions key={current.id} value={current.text} onChange={text => patch({text})}/>
            </Suspense>}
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
        {preview ? <Suspense fallback={<p role="status">Loading preview…</p>}>
            <PromptPreview sections={sections} />
            <details>
                <summary className="cursor-pointer py-2 text-xs font-medium">Text sent to the model</summary>
                <Textarea aria-label="Assembled system prompt" className="min-h-40 font-mono leading-relaxed"
                    readOnly rows={8} value={prompt} />
            </details>
        </Suspense> : <>
            <div id={choices} hidden={!choosing} className="space-y-2 rounded-lg border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">Choose a starting point. You can edit the title and instructions.</p>
                <div className="flex flex-wrap gap-2">
                    {presets.map(starter => <Button key={starter.title} type="button" variant="outline" size="sm"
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
            <span>Section titles appear in the preview only. The model receives the formatted text as plain text.</span>
            <span className={cn('tabular-nums', prompt.length > maxLength && 'text-destructive')}>
                {prompt.length.toLocaleString()} / {maxLength.toLocaleString()} characters
            </span>
        </div>
        <p role="status" className="text-xs text-muted-foreground empty:hidden break-words">{announcement}</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!preview && capabilities}
    </section>;
}
