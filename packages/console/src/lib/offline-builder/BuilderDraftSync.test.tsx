import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BuilderDraftSync } from './BuilderDraftSync';

const mocks = vi.hoisted(() => ({
    has:vi.fn(), open:vi.fn(), enroll:vi.fn(), probe:vi.fn(), sync:vi.fn(), lock:vi.fn(), reload:vi.fn(),
}));
vi.mock('../../../../frontagent/src/offline/client',()=>({
    workspaceDenied:'test:denied',hasWorkspaceOffline:mocks.has,openWorkspaceOffline:mocks.open,ensureWorkspaceOffline:mocks.enroll,
}));
vi.mock('./drafts',()=>({ changedEvent:'test:changed',probeBuilderSession:mocks.probe,syncBuilderDrafts:mocks.sync }));
vi.mock('@/lib/sessionRecovery',async importOriginal=>({
    ...await importOriginal<typeof import('@/lib/sessionRecovery')>(),lockSession:mocks.lock,
}));
vi.mock('@/stores/builder',()=>({useBuilderStore:{getState:()=>({loadPagesFromDatabase:mocks.reload})}}));

const expected={id:'owner',tenant:'one',role:'admin'};
const view=()=>render(<BuilderDraftSync userId="owner" tenant="one" role="admin"/>);
beforeEach(()=>{
    vi.resetAllMocks();
    Object.defineProperty(navigator,'onLine',{configurable:true,value:true});
    mocks.has.mockReturnValue(true);
    mocks.probe.mockResolvedValue({user:'owner',tenant:'one'});
    mocks.open.mockResolvedValue(null);
});
afterEach(()=>{cleanup();Reflect.deleteProperty(navigator,'onLine');});

it('rechecks the original session and reopens a forgotten workspace on explicit Retry',async()=>{
    const store={verified:true};
    mocks.enroll.mockResolvedValue(store);
    mocks.sync.mockResolvedValue({remaining:[],synced:1});
    view();
    fireEvent.click(await screen.findByRole('button',{name:/Sync paused/}));
    mocks.has.mockReturnValue(false);
    fireEvent.click(await screen.findByRole('button',{name:'Retry sync'}));
    await waitFor(()=>expect(mocks.reload).toHaveBeenCalledOnce());
    expect(mocks.probe).toHaveBeenLastCalledWith(expected);
    expect(mocks.enroll).toHaveBeenCalledOnce();
    expect(mocks.sync).toHaveBeenCalledExactlyOnceWith(store,expected);
});

it.each([{id:'second'},{tenant_slug:'other'},{role:'viewer'},{isImpersonating:true}])(
    'locks even when a cross-tab identity signal arrives while disconnected, %o', change=>{
        const path=location.pathname;
        try {
            location.pathname='/frontbase-admin/builder/one';
            Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
            view();
            const user={id:'owner',tenant_slug:'one',role:'admin',...change};
            window.dispatchEvent(new StorageEvent('storage',{key:'frontbase-auth',
                newValue:JSON.stringify({state:{user,isImpersonating:'isImpersonating' in change}})}));
            expect(mocks.lock).toHaveBeenCalledWith(expected);
            expect(mocks.sync).not.toHaveBeenCalled();
        } finally { location.pathname=path; }
    },
);

it('locks a changed session before retrying or revealing any stored drafts',async()=>{
    view();
    fireEvent.click(await screen.findByRole('button',{name:/Sync paused/}));
    mocks.has.mockReturnValue(false);
    mocks.probe.mockResolvedValue('denied');
    fireEvent.click(await screen.findByRole('button',{name:'Retry sync'}));
    await waitFor(()=>expect(mocks.lock).toHaveBeenCalledWith(expected));
    expect(mocks.enroll).not.toHaveBeenCalled();
    expect(mocks.sync).not.toHaveBeenCalled();
});
