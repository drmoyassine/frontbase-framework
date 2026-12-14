import { useState } from 'react';
import { Button } from '@/components/ui/button';

export type AgentRevisionState<T> = {
    version: number;
    activeRevision: number | null;
    active: T | null;
    hasDraft: boolean;
    draft: T | null;
    revisions: { revision: number; name: string | null; publishedAt: string | null; restoredFrom?: number; persona?: string | null; visitorInstructions?: string | null }[];
};
export type AgentRevisionAction = { action: 'publish' } | { action: 'rollback'; revision: number };

export function AgentRevisionControls<T>({ state, disabled, dirty, onApply, historyOnly }: {
    state: AgentRevisionState<T>;
    disabled?: boolean;
    historyOnly?: boolean;
    dirty?: boolean;
    onApply: (action: AgentRevisionAction) => void;
}) {
    const [selection, setSelection] = useState('');
    const previous = state.revisions.filter(row => row.revision !== state.activeRevision);
    const selected = previous.find(row => String(row.revision) === selection);
    return <section aria-label="Agent revisions" className="space-y-2 rounded-md border p-3">
        {!historyOnly && <p className="text-sm">
            {state.activeRevision === null ? 'Unpublished' : 'Published revision ' + state.activeRevision}
            {state.hasDraft && ' · Draft saved'}
            {dirty && ' · Unsaved edits'}
        </p>}
        {historyOnly && !previous.length && <p className="text-sm text-muted-foreground">There are no earlier revisions.</p>}
        <div className="flex flex-wrap items-end gap-2">
            {!historyOnly && <Button type="button" onClick={() => onApply({ action: 'publish' })} disabled={disabled || dirty || !state.hasDraft}>
                Publish draft
            </Button>}
            {previous.length > 0 && <>
                <label className="grid gap-1 text-sm">Previous revision
                    <select className="rounded-md border bg-background p-2" value={selected ? selection : ''}
                        onChange={event => setSelection(event.target.value)} disabled={disabled}>
                        <option value="">Select a revision</option>
                        {previous.map(row => <option key={row.revision} value={row.revision}>
                            {row.revision} · {row.name ?? 'Default settings'}
                            {row.publishedAt && ' · ' + new Date(row.publishedAt).toLocaleString()}
                        </option>)}
                    </select>
                </label>
                <Button type="button" variant="outline" disabled={disabled || dirty || !selected}
                    onClick={() => { onApply({ action: 'rollback', revision: Number(selection) }); setSelection(''); }}>
                    Roll back
                </Button>
            </>}
        </div>
        {selected && <details className="text-sm">
            <summary>Review revision {selected.revision}</summary>
            {selected.persona && <p className="whitespace-pre-wrap break-words">{selected.persona}</p>}
            {selected.visitorInstructions && <p className="whitespace-pre-wrap break-words">Visitor instructions: {selected.visitorInstructions}</p>}
            {!selected.persona && !selected.visitorInstructions && <p>Uses the default prompt.</p>}
        </details>}
    </section>;
}
