import React, { useEffect, useState } from 'react';
import { Bot } from 'lucide-react';
import { WorkspaceAgentChat } from './WorkspaceAgentChat';
import { openWorkspaceAgentTest } from './workspaceAgentProfile';

const PROFILE_SLUG = 'workspace-agent';

export const GlobalAgentChat: React.FC<{ deviceScope?: string }> = ({ deviceScope }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [testId, setTestId] = useState<number>();
    useEffect(() => {
        const openTest = () => { setIsOpen(false); setTestId(previous => (previous ?? 0) + 1); };
        window.addEventListener(openWorkspaceAgentTest, openTest);
        return () => window.removeEventListener(openWorkspaceAgentTest, openTest);
    }, []);

    return (
        <>
            {/* Floating AI Agent Button */}
            <button
                onClick={() => testId ? setTestId(undefined) : setIsOpen(!isOpen)}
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
            {testId && <WorkspaceAgentChat key={testId} isOpen onClose={() => setTestId(undefined)}
                profileSlug={PROFILE_SLUG} deviceScope={deviceScope} />}
        </>
    );
};
