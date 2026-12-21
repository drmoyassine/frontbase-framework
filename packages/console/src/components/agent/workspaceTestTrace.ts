import type { WorkspaceInspection } from '@frontbase/agent/control-plane';
import type { DeviceSession } from './deviceRuntimeSessions';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';

export type LoopStep = 'context' | 'model' | 'access' | 'tool' | 'result' | 'reply' | 'stop';
export type TurnObservation = { step: LoopStep; title: string; ms: number };
export type TestTrace = {
    message: string;
    model: string;
    path: 'Browser' | 'Draft harness' | 'Prompt only' | 'Published harness';
    prompt: string;
    steps: TurnObservation[];
    usage?: string;
    decision?: WorkspaceInspection;
    threads?: number;
    thinking?: boolean;
    outcome?: 'complete'|'failed'|'cancelled';
    allocation?:{window:number;before:number;used:number;ceiling:number;protectedTokens:number;sections:number[]};
    entries?:{section:number;tokens:number;required:boolean}[];
    prefix?:{reused:number;added:number};
    passes?: { started: number; elapsed?: number; tokens?: string }[];
    nativeTools?: string[];
    firstTextMs?: number;
    totalMs?: number;
};

export type StartTest = (message: string, model: string, path: TestTrace['path']) => ReturnType<typeof observeTestTurn>;

// Keep the latest test in React state only. Never copy file bodies, tool arguments,
// tool results, credentials or hidden reasoning into the inspector.
export function observeTestTurn(message: string, model: string, path: TestTrace['path'], profile: WorkspaceAgentProfile,
    emit: (trace: TestTrace) => void) {
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    const trace: TestTrace = {
        message, model, path, prompt: profile.profile?.systemPrompt ?? profile.defaultPrompt, steps: [],
    };
    function record(step: LoopStep, title: string) {
        const ms = elapsed();
        if (step === 'model') trace.passes = [...(trace.passes ?? []), { started: ms }];
        trace.steps = [...trace.steps, { step, title, ms }];
        emit({ ...trace });
    }
    function passUsage(tokens: string) {
        const last = trace.passes?.at(-1);
        if (!last || !trace.passes) return;
        trace.passes = [...trace.passes.slice(0,-1), { ...last, tokens, elapsed: elapsed() - last.started }];
        emit({ ...trace });
    }
    record('context', 'Message submitted');
    if (path === 'Prompt only') record('model', 'Provider request');
    return {
        passUsage,
        profile(current:WorkspaceAgentProfile) {
            // The profile may have changed since the editor opened.
            trace.prompt=current.profile?.systemPrompt ?? current.defaultPrompt;
            emit({...trace});
        },
        inspection(decision:WorkspaceInspection) {
            trace.decision=decision;
            emit({...trace});
        },
        device(session: DeviceSession): DeviceSession {
            return {
                close: () => session.close(),
                generate(...args) {
                    const [, , , , , , , , completion] = args;
                    trace.thinking=completion?.thinking ?? args[1][0]?.thinking;
                    if (completion) trace.nativeTools = completion.tools?.map(tool => tool.function.name) ?? [];
                    // Runtime-added instructions can include retrieved personal or
                    // linked evidence. Keep only the editor's static prompt above.
                    if (completion?.messages.at(-1)?.role === 'tool' || trace.steps.at(-1)?.step === 'tool')
                        record('result', 'Result passed back to the model');
                    record('model', 'Browser generation requested');
                    if(completion)args[8]={...completion,inspectContext:true};
                    return session.generate(...args);
                },
            };
        },
        status(value: string) {
            const cpu=path==='Browser' && /^Reading prompt on CPU · ([1-9]|1[0-2]) threads?$/.exec(value);
            if(cpu){
                trace.threads=Number(cpu[1]);
                emit({...trace});
                return;
            }
            if(path==='Browser' && /^Allocation [0-9]{1,8}(?:,[0-9]{1,8}){16}$/.test(value)){
                const [window,before,used,ceiling,protectedTokens,...sections]=value.slice(11).split(',').map(Number);
                if(window>0 && window<=32768 && used<=ceiling && ceiling<=window && protectedTokens<=used && used<=before){
                    trace.allocation={window,before,used,ceiling,protectedTokens,sections};
                    trace.prefix=undefined;trace.entries=[];
                    emit({...trace});
                }
                return;
            }
            if(path==='Browser'&&trace.allocation&&/^Fragment [0-9]{1,2},[0-5],[0-9]{1,5},[01]$/.test(value)){
                const [index,section,tokens,required]=value.slice(9).split(',').map(Number);
                if(index===(trace.entries?.length??0)&&index<32&&tokens<=trace.allocation.ceiling){
                    trace.entries=[...(trace.entries??[]),{section,tokens,required:!!required}];
                    emit({...trace});
                }
                return;
            }
            if(path==='Browser' && /^Prefix [0-9]{1,5},[0-9]{1,5}$/.test(value)){
                const [reused,added]=value.slice(7).split(',').map(Number);
                if(trace.allocation && reused+added<=trace.allocation.window){
                    trace.prefix={reused,added};
                    emit({...trace});
                }
                return;
            }
            if (['Branch matched · direct reply','Direct reply · tools off','Tool loop · using granted tools',
                'Reasoning enabled for complex request','Reasoning skipped','Using local references · tools off for this reply',
                'Shortened earlier chat for this reply'].includes(value)) record('context',value);
            else if (/^Context \d+\/\d+$/.test(value)) {
                trace.usage = value;
                passUsage(value.slice('Context '.length) + ' context');
            }
            else if (/^Using [a-zA-Z0-9_.-]{1,80}…?$/.test(value))
                record('tool', value);
            else if (value.startsWith('Finding relevant')) record('context', 'Finding relevant tools and skills');
            // Only local status labels and counts enter the trace. Never show encoder errors or query payloads.
            else if (/^MiniLM (?:off|skipped for attachments|skipped for direct read|skipped · no tools available|(?:ready|unavailable · exact reads only|unavailable · using granted tools) · [0-9]+ tools? offered)$/.test(value))
                record('context', value);
        },
        record,
        text() {
            if (trace.firstTextMs !== undefined) return;
            trace.firstTextMs = elapsed();
            record('reply', 'First reply text');
        },
        finish(outcome: 'complete' | 'failed' | 'cancelled') {
            trace.outcome=outcome;
            trace.totalMs = elapsed();
            if (outcome === 'complete') record('reply', 'Turn finished');
            else record('stop', outcome === 'failed' ? 'Turn failed' : 'Turn cancelled');
        },
    };
}
