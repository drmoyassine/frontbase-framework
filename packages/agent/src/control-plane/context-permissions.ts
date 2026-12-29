import {memoryBinding, resolveMemoryAccess, type MemoryDestination, type MemoryRecipient,
    type MemoryReference, type MemoryResolution} from './memory.ts';

/**
 * Pin one model audience per turn. The binding is an equality check, never
 * authority. A host must supply current assignments and enforce source access.
 */
export function contextPermissions(recipient:MemoryRecipient, destination:MemoryDestination) {
    const binding=memoryBinding(recipient);
    if (!binding || !['browser','docker','remote'].includes(destination)) return null;
    const matches=(who:MemoryRecipient,where:MemoryDestination)=>
        where===destination && memoryBinding(who)===binding;
    return {
        matches,
        allows:(live:MemoryResolution|null)=>resolveMemoryAccess(live,destination)?.binding===binding,
        // Host reads may await a network request, a device unlock or database I/O.
        // A changed audience invalidates the result even when the text is identical.
        guard(source:MemoryReference):MemoryReference {
            return {
                async read(who,where,signal) {
                    if (signal.aborted || !matches(who,where)) return null;
                    const value=await source.read(who,where,signal);
                    return !signal.aborted && matches(who,where) ? value : null;
                },
            };
        },
    };
}
