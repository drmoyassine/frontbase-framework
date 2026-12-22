import {expect,it,vi} from 'vitest';
import {streamWorkspaceHarnessReply} from './workspaceHarnessStream';
import {streamChatCompletion} from '../../../../frontagent/src/chat-stream';

const signal=new AbortController().signal;
const hosted={choices:[{delta:{content:'some text'}}]};
const text={type:'text-delta',delta:'some text'};
const edit={type:'tool-output-available',output:{reviewChange:{name:'pages_update',args:{}}}};
const events=(...items:unknown[])=>new Response(items.map(item=>
    'data: '+(typeof item==='string'?item:JSON.stringify(item))+'\n\n').join(''));

it('withholds the write review and rejects unclosed, blocked and aborted streams',async()=>{
    const review=vi.fn();
    for(const extra of [[],[{type:'abort'}],[{type:'finish',finishReason:'length'},'[DONE]']]){
        await expect(streamWorkspaceHarnessReply(events(edit,text,...extra),signal,vi.fn(),undefined,undefined,review))
            .rejects.toThrow();
        expect(review).not.toHaveBeenCalled();
    }
    const render=vi.fn();
    await streamWorkspaceHarnessReply(events(text,{type:'finish',finishReason:'stop'}),signal,render);
    expect(render).toHaveBeenLastCalledWith('some text');
    await streamWorkspaceHarnessReply(events(text,'[DONE]'),signal,render);
});
it('distinguishes model stops without releasing a queued write',async()=>{
    for(const [finishReason,message] of [['length','output limit'],['content-filter','filtered'],['error','reported an error']]){
        const review=vi.fn();
        await expect(streamWorkspaceHarnessReply(events(edit,text,{type:'finish',finishReason},'[DONE]'),signal,vi.fn(),undefined,undefined,review))
            .rejects.toThrow(message);
        expect(review).not.toHaveBeenCalled();
    }
});
it('distinguishes a transport ending from a completed visitor reply',async()=>{
    const render=vi.fn();
    await expect(streamChatCompletion(events(hosted),signal,render)).rejects.toThrow('interrupted');
    await expect(streamChatCompletion(events(hosted,{choices:[{finish_reason:'length'}]},'[DONE]'),signal,render))
        .rejects.toThrow('incomplete');
    await streamChatCompletion(events(hosted,'[DONE]'),signal,render);
    await streamChatCompletion(events(hosted,{choices:[{finish_reason:'stop'}]}),signal,render);
    expect(render).toHaveBeenLastCalledWith('some text');
});
