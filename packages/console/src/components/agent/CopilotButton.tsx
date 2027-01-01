import { createContext, useContext } from 'react';
import { PanelRight, PanelRightClose } from 'lucide-react';

type Dock = { open: boolean; docked: boolean; toggle: () => void };
export const DockContext = createContext<Dock | null>(null);

export function CopilotButton() {
    const dock = useContext(DockContext);
    if (!dock) return null;
    const Icon = dock.open ? PanelRightClose : PanelRight;
    return <button type="button" className="copilot-trigger inline-flex shrink-0 items-center justify-center gap-2 rounded-md border bg-background px-2.5 text-sm font-medium hover:bg-muted"
        aria-label="Toggle Agent Chat" title={dock.open ? 'Close Copilot' : 'Open Copilot'}
        aria-expanded={dock.open} onClick={dock.toggle}>
        <Icon className="size-4" aria-hidden="true"/><span className="hidden xl:inline">Copilot</span>
    </button>;
}
