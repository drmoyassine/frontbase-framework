import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { createAppUserClient, syncAppUserSession } from './app-user-session';
import { disconnectOfflineApp, enableVisitorSaving, previousTurns, queueOfflineSubmission, saveTurn, visitorEnrollment, visitorSavingEnabled } from '../../../frontagent/src/visitor-offline';
import type { OfflineStore } from '../../../frontagent/src/offline/client';
import { openVisitorOffline, prepareVisitorOffline } from '../../../frontagent/src/offline/client';

vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({auth:{}}) }));

const id='b5930ce8-8354-4004-8749-d26bd01a0695';
const key='fb.offline.v1.visitor/'+id;
const workspace='fb.offline.v1.workspace';
const session='fb.offline.v1.visitorSession';
const enrollment=JSON.stringify({scope:'a'.repeat(64)});
const alternate=JSON.stringify({scope:'b'.repeat(64)});
const notified=vi.fn();

beforeEach(()=>{
    vi.stubGlobal('crypto',webcrypto);
    localStorage.setItem(key,enrollment);
    localStorage.setItem(workspace,'admin');
    window.addEventListener('frontbase:app-user-changed',notified);
});
afterEach(()=>{
    window.removeEventListener('frontbase:app-user-changed',notified);
    expect(localStorage.getItem(workspace)).toBe('admin');
    localStorage.clear();
    vi.unstubAllGlobals();
});

it('keeps first-use enrollment disabled across visits and blocks pending setup without any network calls',async()=>{
    localStorage.removeItem(key);
    const verify=visitorEnrollment(id);
    expect(visitorSavingEnabled(id)).toBe(true);
    await disconnectOfflineApp(id);
    expect(visitorSavingEnabled(id)).toBe(false);
    expect(()=>verify(true)).toThrow('Saving is off');
    await expect(queueOfflineSubmission(id,'feedback',{text:'not saved'})).rejects.toThrow('Saving is off');
    expect(fetch).not.toHaveBeenCalled();
    enableVisitorSaving(id);
    expect(visitorSavingEnabled(id)).toBe(true);
});

it('retains a pending visitor request without replaying it and reuses the same ID on completion',async()=>{
    const rows=new Map<string,unknown>();
    const store={put:async (_kind:string,key:string,value:unknown)=>{rows.set(key,value);},
        list:async()=>[...rows].map(([key,value])=>({key,value}))} as unknown as OfflineStore;
    const turn={id:'submission',time:40};
    await saveTurn(store,'Compare offers','','docker',turn);
    expect(await previousTurns(store,'docker')).toEqual([]);
    expect(rows.size).toBe(1);
    for(let retry=0;retry<2;retry++)await saveTurn(store,'Compare offers','Two of three.','docker',turn);
    expect(rows.size).toBe(1);
    expect((await previousTurns(store,'docker')).map(pair=>pair.answer)).toEqual(['Two of three.']);
    expect(await previousTurns(store,'browser')).toEqual([]);
});

it('keeps legacy local history out of hosted prompts and never imports hosted replies into a browser chat',async()=>{
    const entries=[{key:'turn:legacy',value:{question:'local only',answer:'local reply',time:1}}];
    const store={
        put:async (_kind:string,key:string,value:typeof entries[number]['value'])=>{entries.push({key,value});},
        list:async()=>entries
    } as unknown as OfflineStore;
    await saveTurn(store,'hosted','server reply','docker');
    await saveTurn(store,'browser','device reply','browser');
    expect((await previousTurns(store,'docker')).map(turn=>turn.question)).toEqual(['hosted']);
    expect((await previousTurns(store,'browser')).map(turn=>turn.question)).toEqual(['local only','browser']);
});

it('locks every visitor chat in the current tab immediately even when the sign-out bridge is offline',async()=>{
    localStorage.setItem(key+'-other',enrollment);
    vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new TypeError('offline')));
    const logout=syncAppUserSession(null);
    expect(notified).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem(key+'-other')).toBeNull();
    await expect(logout).rejects.toThrow('offline');
    expect(()=>visitorEnrollment(id)).toThrow('Sign-out could not be confirmed');
    await expect(prepareVisitorOffline(id)).rejects.toThrow('Sign-out could not be confirmed');
    expect(fetch).toHaveBeenCalledTimes(1);
});

it('rechecks the SDK session after waiting for downloads even if no device was enrolled',async()=>{
    localStorage.removeItem(key);
    const verify=visitorEnrollment(id);
    vi.stubGlobal('fetch',vi.fn(async()=>new Response('{}')));
    await syncAppUserSession(null);
    expect(verify).toThrow('Device profile changed');
    expect(()=>visitorEnrollment(id)).not.toThrow();
});

it('does not replay a delayed logout against a newer verified login',async()=>{
    const fetcher=vi.fn(async()=>new Response('{}'));
    vi.stubGlobal('fetch',fetcher);
    const logout=syncAppUserSession(null);
    localStorage.setItem(session,'c'.repeat(64));
    localStorage.setItem(key,alternate);
    await logout;
    expect(fetcher).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBe(alternate);
});

it('preserves a verified refresh but locks guest data and a previous account on login',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response('{}')));
    const client=createAppUserClient({type:'supabase',url:'https://auth.example.com',publicKey:'public',binding:'a'.repeat(64)});
    await syncAppUserSession('first-token',{client,user:'first-user'});
    expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem(session)).toMatch(/^[a-f0-9]{64}$/);
    localStorage.setItem(key,enrollment);
    await syncAppUserSession('refresh-token',{client,user:'first-user'});
    expect(localStorage.getItem(key)).toBe(enrollment);
    await syncAppUserSession('another-token',{client,user:'another-user'});
    expect(localStorage.getItem(key)).toBeNull();
    expect(notified).toHaveBeenCalledTimes(2);
});

it.each([401,403,404,409,410])('refuses to restore visitor data after HTTP %d',async status=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response('{}',{status})));
    expect(await openVisitorOffline(id)).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
});

it('rejects a different server scope instead of reconnecting this chat to the new account',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(alternate)));
    await expect(prepareVisitorOffline(id)).rejects.toThrow('account changed');
    expect(localStorage.getItem(key)).toBeNull();
});

it('a stale rejection cannot forget a newer enrollment',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response('{}',{status:403})));
    const pending=openVisitorOffline(id);
    localStorage.setItem(key,alternate);
    expect(await pending).toBeNull();
    expect(localStorage.getItem(key)).toBe(alternate);
});

it('sign-out while preparing an unregistered device prevents a late response from restoring access',async()=>{
    localStorage.removeItem(key);
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(enrollment)));
    const pending=prepareVisitorOffline(id);
    const logout=syncAppUserSession(null);
    await expect(pending).rejects.toThrow('Device profile changed');
    await logout;
    expect(localStorage.getItem(key)).toBeNull();
});
