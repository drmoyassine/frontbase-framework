import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {webcrypto} from 'node:crypto';
import {openDatabase} from '../../../../frontagent/src/offline/database';
import {ensureWorkspaceOffline,prepareWorkspaceOffline,clearWorkspaceOffline,hasOfflinePassphrase,
    setWorkspaceOfflineEnabled,hasWorkspaceOffline,workspaceOfflineEnabled,openWorkspaceOffline}
    from '../../../../frontagent/src/offline/client';

vi.mock('../../../../frontagent/src/offline/store',()=>({
    tables:'',
    OfflineStore:class {
        constructor(readonly scope:string){}
        verified=false;
        async sync(){this.verified=true}
        close(){}
    }
}));
vi.mock('../../../../frontagent/src/offline/database',()=>({
    openDatabase:vi.fn(async()=>({}))
}));
const key='fb.offline.v1.workspace';
const result={scope:'1'.repeat(64),storageKey:'a'.repeat(64),records:[],conflicts:[],accepted:[]};
beforeEach(()=>{
    localStorage.clear();
    vi.stubGlobal('crypto',webcrypto);
    vi.stubGlobal('Worker',class {addEventListener(){} terminate(){}});
    vi.stubGlobal('navigator',{locks:{request:(_id:string,action:()=>unknown)=>action()}});
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json(result)));
});
afterEach(()=>{
    clearWorkspaceOffline();
    localStorage.clear();
    vi.unstubAllGlobals();
});
it('uses an in-memory key by default and retains the protected key only on request',async()=>{
    expect(workspaceOfflineEnabled()).toBe(true);
    const session=await ensureWorkspaceOffline();
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({scope:result.scope});
    expect(hasOfflinePassphrase()).toBe(false);
    expect(await ensureWorkspaceOffline()).toBe(session);
    expect(fetch).toHaveBeenCalledTimes(1);
    await prepareWorkspaceOffline('test passphrase');
    const saved=localStorage.getItem(key)!;
    expect(hasOfflinePassphrase()).toBe(true);
    expect(saved).not.toContain(result.storageKey);
    expect(saved).not.toContain('test passphrase');
    await ensureWorkspaceOffline();
    expect(localStorage.getItem(key)).toBe(saved);
});
it('shares the first connection when chat opens during enrollment',async()=>{
    let start!:()=>void;
    const ready=new Promise<void>(resolve=>{start=resolve});
    const pending=vi.mocked(openDatabase);
    pending.mockClear();
    pending.mockImplementationOnce(async()=>{await ready;return {} as Awaited<ReturnType<typeof openDatabase>>});
    const first=ensureWorkspaceOffline();
    await vi.waitFor(()=>expect(pending).toHaveBeenCalledOnce());
    const second=openWorkspaceOffline();
    start();
    expect(await second).toBe(await first);
    expect(pending).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
});
it('keeps the device disabled until explicitly re-enabled',async()=>{
    await ensureWorkspaceOffline();
    setWorkspaceOfflineEnabled(false);
    expect(hasWorkspaceOffline()).toBe(false);
    expect(await openWorkspaceOffline()).toBeNull();
    await expect(ensureWorkspaceOffline()).rejects.toThrow(/disabled/);
    expect(fetch).toHaveBeenCalledTimes(1);
    setWorkspaceOfflineEnabled(true);
    await ensureWorkspaceOffline();
    expect(hasWorkspaceOffline()).toBe(true);
});
it.each(['logout','opt out','identity change'])('does not enroll from a stale response after %s',async action=>{
    let send!:(page:Response)=>void;
    vi.stubGlobal('fetch',vi.fn(()=>new Promise<Response>(resolve=>{send=resolve})));
    const pending=ensureWorkspaceOffline();
    if(action==='logout')clearWorkspaceOffline();
    else if(action==='opt out')setWorkspaceOfflineEnabled(false);
    else localStorage.setItem(key,JSON.stringify({scope:'b'.repeat(64)}));
    send(Response.json(result));
    await expect(pending).rejects.toThrow();
    expect(localStorage.getItem(key)).toBe(action==='identity change'?JSON.stringify({scope:'b'.repeat(64)}):null);
});
it('never activates on a denied server response',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(null,{status:403})));
    await expect(ensureWorkspaceOffline()).rejects.toThrow(/permission/);
    expect(hasWorkspaceOffline()).toBe(false);
});
