import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WORKSPACE_MAX_TOOL_CALLS, WORKSPACE_MAX_TURN_MS, type LoopSettings } from '@frontbase/agent/control-plane';
import { WorkspaceLoopEditor, workspaceLoopError } from './WorkspaceLoopEditor';

afterEach(cleanup);

it('shows the return path, links to shared controls and keeps the setup visible before tool selection', () => {
    const openTools = vi.fn(), openSettings = vi.fn();
    const shared = { openTools, openSettings, loop: undefined, updateLoop: vi.fn() };
    const { rerender } = render(<WorkspaceLoopEditor {...shared} toolCount={2} activeStep="result" />);
    expect(screen.getByText('Return result to model')).toBeVisible();
    expect(screen.getByRole('button', { name: /Review result/ })).toHaveAttribute('aria-current', 'step');
    fireEvent.click(screen.getByRole('button', { name: /Check access/ }));
    expect(screen.getByText(/A draft cannot grant itself access/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Edit available tools' }));
    expect(openTools).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: /Model decides/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Model settings' }));
    expect(openSettings).toHaveBeenCalledOnce();
    rerender(<WorkspaceLoopEditor {...shared} toolCount={0} />);
    expect(screen.getByText('Return result to model')).toBeVisible();
    expect(screen.getByText('Awaiting tool selection')).toBeVisible();
    expect(screen.queryByText('Direct reply')).toBeNull();
    expect(screen.getByText(/0 tool calls/)).toBeVisible();
});

it.each(['tools','smart'] as const)('allows %s setup for visitors without access to any tools',mode=>{
    const openTools=vi.fn(),updateLoop=vi.fn();
    render(<WorkspaceLoopEditor loop={{mode,writePolicy:'deny'}} visitor toolCount={0}
        openTools={openTools} updateLoop={updateLoop} openSettings={vi.fn()}/>);
    expect(screen.getByRole('status')).toHaveTextContent('public read-only tool');
    fireEvent.click(screen.getByRole('button',{name:/Check access/}));
    expect(screen.getByLabelText('Use read-only tools only')).toBeDisabled();
    fireEvent.click(screen.getByRole('button',{name:/Run tool/}));
    fireEvent.change(screen.getByLabelText('Extra attempts for unavailable reads'),{target:{value:'2'}});
    expect(updateLoop).toHaveBeenCalledWith({readRetries:2});
    fireEvent.click(screen.getByRole('button',{name:'Choose tools'}));
    expect(openTools).toHaveBeenCalledOnce();
    expect(updateLoop).toHaveBeenCalledOnce();
});

it('keeps grants when switching modes and edits the selected node', () => {
    function Example(){
        const [loop, setLoop] = useState<LoopSettings>({});
        return <WorkspaceLoopEditor loop={loop} updateLoop={patch=>setLoop({...loop,...patch})}
            openTools={vi.fn()} openSettings={vi.fn()} toolCount={3} />;
    }
    render(<Example />);
    fireEvent.click(screen.getByLabelText('Direct'));
    expect(screen.queryByRole('button',{name:/Run tool/})).toBeNull();
    fireEvent.click(screen.getByLabelText('Tool loop'));
    fireEvent.click(screen.getByRole('button',{name:/Check access/}));
    fireEvent.click(screen.getByLabelText('Use read-only tools only'));
    fireEvent.click(screen.getByRole('button',{name:/Run tool/}));
    fireEvent.click(screen.getByLabelText(/Run independent reads together/));
    expect(screen.getByLabelText(/Run independent reads together/)).toBeChecked();
    const passes = screen.getByLabelText('Model passes per turn');
    fireEvent.change(passes,{target:{value:'1'}});
    expect(screen.queryByRole('button',{name:/Run tool/})).toBeNull();
    expect(screen.getByLabelText('Tool calls per turn')).toBeDisabled();
    fireEvent.change(passes,{target:{value:'3'}});
    fireEvent.change(screen.getByLabelText('Extra attempts for unavailable reads'),{target:{value:'1'}});
    fireEvent.click(screen.getByLabelText('Smart'));
    expect(screen.getByLabelText('Extra attempts for unavailable reads')).toHaveValue('1');
    fireEvent.click(screen.getByRole('button',{name:/Check access/}));
    expect(screen.getByLabelText('Use read-only tools only')).toBeChecked();
});

it('edits the three shared loop fields independently and restores inherited limits', () => {
    function Draft() {
        const [loop, setLoop] = useState<LoopSettings>({});
        return <WorkspaceLoopEditor loop={loop} updateLoop={patch => setLoop({ ...loop, ...patch })}
            openSettings={vi.fn()} openTools={vi.fn()} toolCount={1} />;
    }
    render(<Draft />);
    fireEvent.click(screen.getByLabelText('Text'));
    const calls = screen.getByLabelText('Tool calls per turn');
    const deadline = screen.getByLabelText('Turn deadline (ms)');
    fireEvent.change(calls, { target: { value: 3 } });
    fireEvent.change(deadline, { target: { value: 45000 } });
    expect(screen.getByText('3 calls max')).toBeVisible();
    expect(screen.getByLabelText('Text')).toBeChecked();
    expect(deadline).toHaveValue(45000);
    fireEvent.change(calls, { target: { value: WORKSPACE_MAX_TOOL_CALLS + 1 } });
    expect(screen.getByRole('alert')).toHaveTextContent('Tool calls per turn');
    fireEvent.change(calls, { target: { value: '' } });
    expect(calls).toHaveValue(null);
    expect(deadline).toHaveValue(45000);
    fireEvent.change(deadline, { target: { value: WORKSPACE_MAX_TURN_MS + 1 } });
    expect(screen.getByRole('alert')).toHaveTextContent('Turn deadline');
    fireEvent.change(deadline, { target: { value: '' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(workspaceLoopError({ maxToolSteps: 1.5 })).not.toBe('');
    expect(workspaceLoopError({ maxToolSteps: WORKSPACE_MAX_TOOL_CALLS, turnBudgetMs: WORKSPACE_MAX_TURN_MS })).toBe('');
    // The save gate rejects a tool-call mode the radios never offer; every offered mode still saves.
    expect(workspaceLoopError({ toolCalling: 'javascript' as never })).toBe('Choose automatic, native or text tool calls.');
    for (const toolCalling of ['auto', 'native', 'text'] as const) expect(workspaceLoopError({ toolCalling })).toBe('');
});

it('makes calculation preferences optional and specific to Smart',()=>{
    const updateLoop=vi.fn();
    const props={updateLoop,openTools:vi.fn(),openSettings:vi.fn(),toolCount:0};
    const {rerender}=render(<WorkspaceLoopEditor {...props} loop={{mode:'smart'}}/>);
    fireEvent.click(screen.getByText('Smart answers'));
    fireEvent.change(screen.getByLabelText('Simple calculations'),{target:{value:'exact'}});
    expect(updateLoop).toHaveBeenCalledWith({calculation:'exact'});
    rerender(<WorkspaceLoopEditor {...props} loop={{mode:'direct',calculation:'exact'}}/>);
    expect(screen.queryByText('Smart answers')).toBeNull();
    rerender(<WorkspaceLoopEditor {...props} loop={{mode:'smart',calculation:'exact'}}/>);
    expect(screen.getByLabelText('Simple calculations')).toHaveValue('exact');
});
