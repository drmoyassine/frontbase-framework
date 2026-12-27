import type { ReactNode } from 'react';
import { Bot, History, PanelsTopLeft, Settings2, Workflow } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const tabs = [['Prompt', PanelsTopLeft], ['Loop', Workflow], ['Settings', Settings2]] as const;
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
                <Button type="button" size="sm" variant="outline" disabled={!onSave} onClick={onSave}>Save draft</Button>
                <Button type="button" size="sm" disabled={!onPublish} onClick={onPublish}>Publish draft</Button>
            </div>
        </header>
        <div className="flex flex-wrap items-center justify-between gap-1 border-b px-3 sm:px-4">
            <div role="group" aria-label="Editor tabs" className="flex gap-3 sm:gap-5">
                {tabs.map(([label, Icon]) => <button key={label} type="button" aria-pressed={tab === label}
                    aria-controls={id + label} onClick={() => setTab(label)}
                    className={cn('inline-flex items-center gap-1.5 border-b-2 py-3 text-sm font-medium hover:text-foreground',
                        tab === label ? 'border-primary' : 'border-transparent text-muted-foreground')}>
                    <Icon className="hidden size-4 sm:block" />{label}
                </button>)}
            </div>
            {testControl}
        </div>
    </>;
}
