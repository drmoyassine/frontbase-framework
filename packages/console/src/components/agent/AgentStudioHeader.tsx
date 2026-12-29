import type { ReactNode } from 'react';
import { Bot, History, PanelsTopLeft, Settings2, Workflow, BookOpen, Brain, MessagesSquare, Wrench, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const tabs = [
    ['Prompt', PanelsTopLeft], ['Capabilities', Wrench], ['Knowledge', BookOpen], ['Memory', Brain],
    ['Loop', Workflow], ['Channels', MessagesSquare], ['Settings', Settings2],
] as const;
export type StudioTab = typeof tabs[number][0];

export function AgentStudioHeader({ id, tab, setTab, name, activeRevision, hasDraft, dirty, runtime,
    previous, history, onHistory, onSave, onPublish, testControl }: {
    id: string; tab: StudioTab; setTab: (tab: StudioTab) => void;
    name: string; activeRevision?: number | null; hasDraft?: boolean; dirty: boolean; runtime?: ReactNode;
    previous: number; history: boolean; onHistory?: () => void;
    onSave?: () => void; onPublish?: () => void; testControl?: ReactNode;
}) {
    return <>
        <header className="flex flex-wrap items-center justify-between gap-2 p-3 pb-1 sm:px-4">
            <div className="flex min-w-0 items-center gap-2">
                <span className="rounded-lg bg-primary p-2 text-primary-foreground"><Bot className="size-5" /></span>
                <div className="min-w-0">
                    <h3 className="[overflow-wrap:anywhere] text-base font-semibold">{name}</h3>
                    <p className="text-xs text-muted-foreground">
                        {activeRevision == null ? 'Unpublished' : 'Published revision ' + activeRevision}
                        {runtime && <> · {runtime}</>}
                        {dirty ? ' · Unsaved edits' : hasDraft ? ' · Saved draft' : ''}
                    </p>
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">

                {onHistory && <Button type="button" size="sm" variant="ghost" aria-label="Revision history"
                    aria-expanded={history} title="Revision history" onClick={onHistory}>
                    <History />{previous > 0 && previous}
                </Button>}
                {testControl}
                <Button type="button" size="sm" variant="outline" disabled={!onSave} onClick={onSave}>Save draft</Button>
                <Button type="button" size="sm" disabled={!onPublish} onClick={onPublish}>Publish draft</Button>
            </div>
        </header>
        <div className="flex flex-wrap items-center justify-between gap-1 border-b px-3 sm:px-4">
            <div role="group" aria-label="Editor tabs" className="flex min-w-0 flex-wrap items-center gap-x-3 lg:gap-x-5">
                {tabs.map(([label, Icon]) => <button key={label} type="button" aria-pressed={tab === label}
                    aria-controls={id + label} onClick={() => setTab(label)}
                    className={cn('inline-flex min-h-10 shrink-0 items-center gap-1.5 border-b-2 py-2.5 text-sm font-medium hover:text-foreground',
                        tab === label ? 'border-primary' : 'border-transparent text-muted-foreground')}>
                    <Icon aria-hidden="true" className="hidden size-4 lg:block" />{label}
                </button>)}
            </div>
        </div>
    </>;
}

/** Summarize draft selections here. The owning panel is the only place that grants access. */
export function PromptSources({tools, skills, knowledge, context, navigate}: {
    tools: string[]; skills: string[]; knowledge: string; context: string; navigate: (tab: StudioTab)=>void;
}) {
    const rows = [
        ['Capabilities', Wrench, 'Tools and skills', [...tools, ...skills].join(' · ') || 'None selected'],
        ['Knowledge', BookOpen, 'Reference sources', knowledge || 'None selected'],
        ['Memory', Brain, 'Conversation context', context],
    ] as const;
    return <div className="grid min-w-0 gap-2 py-2 md:grid-cols-3" aria-label="Prompt inputs">
        {rows.map(([tab, Icon, label, detail])=><button type="button" key={tab}
            onClick={()=>navigate(tab)} aria-label={'Manage '+tab.toLowerCase()}
            className="min-w-0 rounded-lg border p-3 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
            <span className="flex items-center gap-2 text-sm font-medium"><Icon className="size-4" aria-hidden/>{label}
                <ChevronRight className="ml-auto size-4" aria-hidden/></span>
            <span className="mt-1 block truncate text-xs text-muted-foreground" title={detail}>{detail}</span>
        </button>)}
    </div>;
}
