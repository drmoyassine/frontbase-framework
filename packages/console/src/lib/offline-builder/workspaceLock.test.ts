import { afterEach, expect, it, vi } from 'vitest';
import { OfflineStore } from '../../../../frontagent/src/offline/store';

afterEach(()=>vi.unstubAllGlobals());

it('denies access immediately but drains pending database work before closing the sync worker',async()=>{
    const held = new Set<string>();
    vi.stubGlobal('navigator',{locks:{request:async(name:string,action:()=>Promise<void>)=>{
        held.add(name);
        try { await action(); } finally { held.delete(name); }
    }}});
    let finish!:()=>void;
    const cursor = new Promise<{rows:[]}>(resolve=>{finish=()=>resolve({rows:[]});});
    const db={query:vi.fn(()=>cursor),close:vi.fn(async()=>held.size)};
    const exchange=vi.fn();
    const store=new OfflineStore('fixture',db as never,{} as never,exchange);
    store.verified=true;
    const running=store.sync();
    expect(db.query).toHaveBeenCalledOnce();
    store.close();
    expect(store.verified).toBe(false);
    await expect(store.getLocal('builder')).rejects.toThrow(/locked/);
    await expect(store.sync()).rejects.toThrow(/locked/);
    expect(db.close).not.toHaveBeenCalled();
    finish();
    await expect(running).rejects.toThrow(/locked/);
    expect(exchange).not.toHaveBeenCalled();
    expect(held.size).toBe(0);
    expect(db.close).toHaveBeenCalledOnce();
    await expect(db.close.mock.results[0]?.value).resolves.toBe(0);
});
