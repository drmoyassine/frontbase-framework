import React, { useEffect, useState } from 'react';
import { Bot } from 'lucide-react';
import { WorkspaceAgentChat } from './WorkspaceAgentChat';
import { openWorkspaceAgentTest, type WorkspaceAgentProfile } from './workspaceAgentProfile';

const PROFILE_SLUG = 'workspace-agent';

export const GlobalAgentChat: React.FC<{ deviceScope?: string }> = ({ deviceScope }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [test, setTest] = useState<{ key: number; profile: WorkspaceAgentProfile; scope?: string }>();
    useEffect(() => {
        const openTest = (event: Event) => {
            const profile = (event as CustomEvent<WorkspaceAgentProfile>).detail;
            if (!profile) return;
            setIsOpen(false);
            setTest(previous => ({ key: (previous?.key ?? 0) + 1, profile, scope: deviceScope }));
        };
        const openChat = () => { setTest(undefined); setIsOpen(true); };
        window.addEventListener('frontbase:open-workspace-chat', openChat);
        window.addEventListener(openWorkspaceAgentTest, openTest);
        return () => {
            window.removeEventListener('frontbase:open-workspace-chat', openChat);
            window.removeEventListener(openWorkspaceAgentTest, openTest);
        };
    }, [deviceScope]);

    const scopedTest = test?.scope === deviceScope ? test : undefined;
    return (
        <>
            {/* Floating AI Agent Button */}
            <button
                onClick={() => scopedTest ? setTest(undefined) : setIsOpen(!isOpen)}
                className="fixed bottom-6 right-6 z-40 w-14 h-14 bg-primary text-primary-foreground rounded-full shadow-lg hover:shadow-xl transition-all flex items-center justify-center hover:scale-105"
                aria-label="Toggle Agent Chat"
            >
                <Bot className="w-6 h-6" />
            </button>

            <WorkspaceAgentChat 
                isOpen={isOpen} 
                onClose={() => setIsOpen(false)} 
                profileSlug={PROFILE_SLUG}
                deviceScope={deviceScope}
            />
            {scopedTest && <WorkspaceAgentChat key={scopedTest.key} isOpen onClose={() => setTest(undefined)} preview={scopedTest.profile}
                profileSlug={PROFILE_SLUG} deviceScope={deviceScope} />}
        </>
    );
};
