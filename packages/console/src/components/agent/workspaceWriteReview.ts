import { recordedPage } from '@frontbase/agent/control-plane';
import { profileApi } from './workspaceAgentProfile';
import { modelRequest } from './workspaceModels';

/** Only the interactive client receives a review token. Never add it to model messages. */
export async function reviewWorkspaceWrite(name: string, args: unknown, signal: AbortSignal, label = name, updated?: (id:string)=>void, routingTag?: string) {
    signal.throwIfAborted();
    const details = JSON.stringify(args, null, 2);
    if (!details || details.length > 2000) return 'Write withheld. This change is too large to review in chat.';
    const post = <T>(fields: Record<string, unknown>) => modelRequest<T>(profileApi + '/tool', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(routingTag && {'x-frontbase-routing-tag': routingTag}) },
        body: JSON.stringify({ name, args, ...fields }), signal,
    });
    const { token } = await post<{token:string}>({review:true});
    if (!token) throw new Error('The workspace could not prepare this change.');
    signal.throwIfAborted();
    if (!window.confirm(['Allow this workspace change?', label === name ? name : label + ' (' + name + ')', details].join('\n\n')))
        return 'The user declined this change. Do not retry it.';
    signal.throwIfAborted();
    const { result } = await post<{result:string}>({approval:token});
    const id = name==='pages_update' && recordedPage((args as {id?:unknown})?.id);
    if (id && !signal.aborted) updated?.(id);
    return result;
}
