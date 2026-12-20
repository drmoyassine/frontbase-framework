import {describe,it,expect,vi,afterEach} from 'vitest';
import {SessionDataGate,SessionRecoveryController,safeAdminReturn,configureSessionRecovery,handleAdminUnauthorized,assertAdminSessionRequest} from './sessionRecovery';
const identity={id:'owner',tenant:'project',role:'admin'};
const valid={status:'authenticated' as const,identity,user:{id:'owner'},tenant:null};
function fixture(probe=vi.fn(async()=>({status:'unauthenticated' as const}))){const invalid=vi.fn(),recovered=vi.fn();const controller=new SessionRecoveryController({identity:()=>identity,probe,invalid,recovered});return {controller,probe,invalid,recovered};}
afterEach(()=>{window.location.pathname='/';});
describe('administrator session recovery',()=>{
 it('locks the original tab on a successful but changed login and only resumes after an exact retry',async()=>{
    const probe=vi.fn<any>().mockResolvedValueOnce({...valid,identity:{...identity,role:'viewer'}}).mockResolvedValueOnce(valid);
    const f=fixture(probe);
    f.controller.lock(identity);
    f.controller.lock({...identity,role:'viewer'});
    expect(f.invalid).toHaveBeenCalledOnce();
    expect(f.controller.snapshot().status).toBe('account-changed');
    await f.controller.retry();
    expect(f.recovered).not.toHaveBeenCalled();
    await Promise.all([f.controller.retry(),f.controller.retry()]);
    expect(f.recovered).toHaveBeenCalledOnce();
    expect(f.controller.snapshot().status).toBe('idle');
 });
 it('prevents App store resets during expiry and refetches over drafts after recovery, while retaining normal logout cleanup',()=>{const gate=new SessionDataGate();expect(gate.decide(false,'idle')).toBe('clear');expect(gate.decide(true,'idle')).toBe('load');expect(gate.decide(true,'checking')).toBe('hold');expect(gate.decide(false,'expired')).toBe('hold');expect(gate.decide(false,'idle')).toBe('hold');expect(gate.decide(true,'idle')).toBe('hold');expect(gate.decide(false,'idle')).toBe('clear');});
 it('deduplicates concurrent rejected requests, retains the expired state and never replays work',async()=>{let resolve!:(v:any)=>void;const probe=vi.fn(()=>new Promise<any>(r=>resolve=r));const f=fixture(probe);const first=f.controller.report(),second=f.controller.report();expect(first).toBe(second);expect(f.controller.snapshot().status).toBe('checking');resolve({status:'unauthenticated'});await first;expect(f.invalid).toHaveBeenCalledTimes(1);await f.controller.report();expect(probe).toHaveBeenCalledTimes(1);expect(f.controller.snapshot().status).toBe('expired');});
 it('does not log out for a provider-specific 401 when the admin session is valid',async()=>{const f=fixture(vi.fn(async()=>valid) as any);expect(await f.controller.report()).toBe(false);expect(f.invalid).not.toHaveBeenCalled();});
 it('preserves state on inconclusive network/server failures',async()=>{const f=fixture(vi.fn(async()=>{throw Error('network');}) as any);expect(await f.controller.report()).toBe(false);expect(f.invalid).not.toHaveBeenCalled();expect(f.controller.snapshot().status).toBe('idle');});
 it('resumes only the same account, workspace and permission level',async()=>{const probe=vi.fn<any>().mockResolvedValueOnce({status:'unauthenticated'}).mockResolvedValueOnce({...valid,identity:{...identity,tenant:'other'}}).mockResolvedValueOnce(valid);const f=fixture(probe);await f.controller.report();await f.controller.retry();expect(f.controller.snapshot().status).toBe('account-changed');expect(f.recovered).not.toHaveBeenCalled();await f.controller.retry();expect(f.recovered).toHaveBeenCalledWith(valid);expect(f.controller.snapshot().status).toBe('idle');});
 it('observes only same-origin protected admin API 401s, not auth/login, 403, external or public browsing',async()=>{const f=fixture();configureSessionRecovery(f.controller);window.location.pathname='/frontbase-admin/dashboard';for(const [url,status] of [['/api/pages/',403],['https://elsewhere.test/api/pages/',401],['/api/auth/login',401],['/health',401]] as const)expect(await handleAdminUnauthorized(url,status)).toBe(false);expect(f.probe).not.toHaveBeenCalled();await handleAdminUnauthorized('/api/pages/',401);expect(f.probe).toHaveBeenCalledTimes(1);expect(()=>assertAdminSessionRequest('/api/pages/')).toThrow('Sign in again');expect(()=>assertAdminSessionRequest('/api/auth/me')).not.toThrow();window.location.pathname='/ar/';expect(await handleAdminUnauthorized('/api/pages/',401)).toBe(false);});
 it('keeps safe query/hash return paths and rejects external, control, backslash and login-loop destinations',()=>{expect(safeAdminReturn('/builder/123?tab=options#selection')).toBe('/builder/123?tab=options#selection');for(const path of ['https://evil.test','//evil.test','/\\evil.test','/login?returnTo=/login','/signup','/a\n'])expect(safeAdminReturn(path)).toBe('/dashboard');});
});
