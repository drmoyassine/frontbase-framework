import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bot } from 'lucide-react';
import { DockContext } from './CopilotButton';
import { WorkspaceAgentChat } from './WorkspaceAgentChat';
import { openWorkspaceAgentTest, type WorkspaceAgentProfile } from './workspaceAgentProfile';
import './copilot.css';

const smallScreen = '(max-width: 1023px)';
export function GlobalAgentChat({deviceScope, children, offline = false, available = true}: {
    deviceScope?: string; children?: React.ReactNode; offline?: boolean; available?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [floating, setFloating] = useState(false);
    const [width, setWidth] = useState(392);
    const [compact, setCompact] = useState(() => window.matchMedia?.(smallScreen).matches ?? false);
    const [test, setTest] = useState<{ key: number; profile: WorkspaceAgentProfile; scope?: string }>();
    const work = useRef<HTMLDivElement>(null);
    const panel = useRef<HTMLElement>(null);
    const trigger = useRef<HTMLElement | null>(null);
    const scopedTest = test?.scope === deviceScope ? test : undefined;
    const visible = available && (open || !!scopedTest);
    const docked = visible && !compact && !floating;
    const close = () => {setOpen(false); setTest(undefined);};
    const toggle = () => visible ? close() : setOpen(true);
    useEffect(() => {
        const media = window.matchMedia?.(smallScreen);
        const resize = () => setCompact(!!media?.matches);
        media?.addEventListener?.('change', resize);
        const openTest = (event: Event) => {
            const profile = (event as CustomEvent<WorkspaceAgentProfile>).detail;
            if (!profile) return;
            setOpen(false);
            setTest(previous => ({key:(previous?.key ?? 0)+1,profile,scope:deviceScope}));
        };
        const openChat = () => { setTest(undefined); setOpen(true); };
        window.addEventListener('frontbase:open-workspace-chat', openChat);
        window.addEventListener(openWorkspaceAgentTest, openTest);
        return () => {
            media?.removeEventListener?.('change',resize);
            window.removeEventListener('frontbase:open-workspace-chat',openChat);
            window.removeEventListener(openWorkspaceAgentTest,openTest);
        };
    }, [deviceScope]);

    useLayoutEffect(() => {
        if (work.current) work.current.inert = compact && visible;
    }, [compact, visible]);
    useLayoutEffect(() => {
        if (visible) {
            trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            panel.current?.focus({preventScroll:true});
        } else if (trigger.current) {
            const target = trigger.current.isConnected && trigger.current!==document.body ? trigger.current : document.querySelector<HTMLElement>('.copilot-trigger');
            target?.focus({preventScroll:true});
            trigger.current = null;
        }
    }, [visible]);

    useEffect(() => {
        if (!visible || !compact) return;
        // Removing a focused control, such as a confirmation button, can leave
        // focus on the document while the rest of the app is inert.
        const dismiss = (event: KeyboardEvent) => {
            if (event.key==='Escape' && !event.defaultPrevented && event.target===document.body &&
                !document.querySelector('dialog[open],[role="dialog"]')) close();
        };
        window.addEventListener('keydown',dismiss);
        return () => window.removeEventListener('keydown',dismiss);
    },[compact,visible]);

    useLayoutEffect(()=>{ if (!available) close(); }, [available]);
    const resize = (next: number) => setWidth(Math.min(580, Math.max(336, Math.round(next))));
    const placement = {floating,compact,toggle:()=>setFloating(prev=>!prev),offline};
    return <div className="copilot-frame" data-docked={docked} data-offline={offline}
        style={{'--copilot-size': width+'px'} as React.CSSProperties}>
        <div ref={work} className="copilot-surface">
            <DockContext.Provider value={available ? {open:visible,docked,toggle} : null}>{children}</DockContext.Provider>
            {!children && <button type="button" aria-label="Toggle Agent Chat" aria-expanded={visible} hidden={visible} onClick={toggle}
                className="copilot-trigger fixed bottom-6 right-6 rounded-full bg-primary p-3 text-primary-foreground"><Bot/></button>}
        </div>
        <aside className="copilot-panel" aria-label="Copilot" tabIndex={-1} hidden={!visible} ref={panel}
            data-floating={floating && !compact}
            onKeyDown={event=>{
                if(event.key==='Escape' && !event.defaultPrevented && !event.currentTarget.querySelector('dialog[open]')) close();
            }}>
            {docked && <div className="copilot-resize" role="separator" aria-label="Copilot width" aria-orientation="vertical"
                tabIndex={0} aria-valuemin={336} aria-valuemax={580} aria-valuenow={width}
                onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
                onPointerMove={e=>{
                    if(e.currentTarget.hasPointerCapture(e.pointerId))resize(window.innerWidth-e.clientX);
                }}
                onKeyDown={e=>{
                    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
                        e.preventDefault();
                        resize(width+(e.key==='ArrowLeft'?24:-24));
                    }
                }}/>}
            {available && <WorkspaceAgentChat key={deviceScope} isOpen={open} onClose={close} deviceScope={deviceScope} placement={placement}/>}
            {available && scopedTest && <WorkspaceAgentChat key={'test-'+scopedTest.key} isOpen onClose={close}
                preview={scopedTest.profile} deviceScope={deviceScope} placement={placement}/>}
        </aside>
    </div>;
};
