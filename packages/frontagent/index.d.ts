export type Message = { role: 'user' | 'assistant' | 'system'; content: string; thinking?: boolean; images?: { name: string; dataUrl: string }[] };
export type AgentTool = { name: string; description: string; run(args: unknown, signal: AbortSignal): unknown };
export declare const clockTool: AgentTool;
export declare function createFrontagent(options?: {
    model?: 'nano' | 'mini' | 'vision' | 'qwen';
    /** Filter granted browser tools with MiniLM on this device. Enabled by default. */
    semantic?: boolean;
    context?: 4096 | 8192 | 32768; modelUrl?: string; projectorUrl?: string; tools?: AgentTool[];
}): {
    generate(messages: Message[], signal: AbortSignal, render: (text: string) => void, status?: (text: string) => void): Promise<void>;
    close(): Promise<void> | void;
};

/** Saving defaults to on. Show a device choice before opening a collection or queueing a submission. */
export declare function visitorSavingEnabled(profileId:string):boolean;
/** Store ordinary text fields on first use and sync to the site's private inbox. No workflow runs here. */
export declare function queueOfflineSubmission(profileId:string, formId:string, fields:Record<string,string>, submissionId?:string):Promise<string>;
/** Explicitly re-enable saving after a disconnect and refresh offline files without downloading a model. */
export declare function prepareOfflineApp(profileId:string, page?:string):Promise<void>;
/** Keep saving off for this browser and profile until explicitly enabled. Does not delete server data. */
export declare function disconnectOfflineApp(profileId:string):Promise<void>;
export type OfflineFields = Record<string,string>;
/** Explicit draft capture for ordinary form fields. Never submits a workflow. */
export declare function openOfflineForm(profileId:string, formId:string, fields:readonly string[]):Promise<{
    save(form:HTMLFormElement):Promise<void>;
    restore(form:HTMLFormElement):Promise<boolean>;
    clear():Promise<void>;
    sync():Promise<void>;
    conflicts():Promise<{id:string;op:string;local:OfflineFields|null}[]>;
    resolve(op:string,choice:'keep-local'|'keep-server'):Promise<void>;
    queue(form:HTMLFormElement,submissionId:string):Promise<string>;
    receipt(submissionId:string):Promise<'pending'|'synced'|'missing'|'conflict'>;
}>;
export declare function openOfflineCollection(profileId:string, collection:string):Promise<{
    get(id:string):Promise<OfflineFields|undefined>;
    list():Promise<{id:string;fields:OfflineFields}[]>;
    put(id:string, fields:OfflineFields):Promise<void>;
    remove(id:string):Promise<void>;
    sync():Promise<void>;
    conflicts():Promise<{id:string;op:string;local:OfflineFields|null}[]>;
    resolve(op:string, choice:'keep-local'|'keep-server'):Promise<void>;
}>;
