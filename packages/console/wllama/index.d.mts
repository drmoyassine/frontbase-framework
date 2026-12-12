import type { Wllama as Upstream } from '@wllama/wllama';
export { ModelManager } from '@wllama/wllama';
export type { ChatCompletionMessage, ResultTimings } from '@wllama/wllama';

type LoadArgs = Parameters<Upstream['loadModelFromUrl']>;
/** Matched wllama 4.0.0 bridge and CPU-only WASM. See README.md for reconstruction. */
export declare class Wllama extends Upstream {
    loadModelFromUrl(source: LoadArgs[0], options?: NonNullable<LoadArgs[1]> & { frontbase_cache?: boolean }): Promise<void>;
    saveSlotState(idSlot?: number, sharedPrefixTokens?: number): Promise<Uint8Array>;
}
