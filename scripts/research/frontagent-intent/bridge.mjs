import assert from 'node:assert/strict';
import {route,transition} from './intent.mjs';

// Hold a read to the same turn, identity, ordered choices and current grants.
// This supplements session.read's single-use ticket and the host's own grant checks.
export function fence(frame, registry, signal) {
    const profile=registry?.profile;
    const stamp=()=>JSON.stringify([frame?.scope,frame?.choices,frame?.sequence,
        registry?.tools?.map(t=>[t.name,t.write]),profile?.tools,profile?.loop,profile?.skills,
        profile?.systemPrompt,registry?.defaultPrompt,registry?.liveSuffix]);
    const captured=stamp();
    return ()=>{
        if (signal.aborted || window.frame!==frame || profile!==registry?.profile || captured!==stamp())
            throw new DOMException('Request changed','AbortError');
    };
}

export function patch(source,before,after) {
    assert.equal(source.split(before).length,2,'Drift at '+before);
    return source.replace(before,()=>after);
}

export function routing(install) {
    return install+';window.intentFence='+fence.toString()+';('+function(route) {
        const base=window.previous;
        window.previous=(query,tools,advice,registry,question=false)=>{
            const plan=base(query,tools,advice,registry);
            return route(query,tools,registry,plan,window.parseDirect,question===true);
        };
    }.toString()+')('+route.toString()+');';
}

// Use the same 3B session, parser, signed-in fixture, renderer and controls.
// Overlay only the intent transition. No oracle or expected fields enter Chrome.
export function guarded(page) {
    return {evaluate(script) {
        script=patch(script,'const result=session.step',
            'input=('+transition.toString()+')(query,window.frame.choices,session.pending(),input,parse,advice);'+
            'const result=session.step');
        script=patch(script,'let plan=fallback();',
            'if(input.disengaged)return {kind:"orphan",reason:"intent-expired",text:"Which request would you like to make?"};'+
            'let plan=input.question?window.previous(query,candidates,advice,registry,true):fallback();');
        script=patch(script,'const value=await session.read','const verify=window.intentFence(window.frame,registry,signal);verify();const value=await session.read');
        script=patch(script,'return value?','verify();return value?');
        return page.evaluate(script);
    }};
}
