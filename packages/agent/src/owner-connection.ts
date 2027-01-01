import type {HostConnection} from './custom-model.ts';

/** This handle is resolved by the trusted host from its own connection store.
 * No address, header or credential in the prompt, UI or exported pin is used.
 * The host transport must enforce DNS/IP policy on every connection. */
export interface OwnerTransport {
    resolve:(identifier:string,signal:AbortSignal)=>Promise<{
        tenant:string;agent:string;revision:string;origin:string;grantVersion:string;
        send:(url:URL,init:RequestInit)=>Promise<Response>;
    }|null>;
}
export interface OwnerBinding {
    tenant:string;agent:string;revision:string;connection:string;origin:string;grantVersion:string;
}
export function ownerConnection(input:OwnerBinding,host:OwnerTransport):HostConnection{
    const scope=Object.freeze({...input});
    const origin=new URL(scope.origin);
    if(origin.origin!==scope.origin||origin.protocol!=='https:'||origin.username||origin.password||
        ![scope.tenant,scope.agent,scope.revision,scope.connection,scope.grantVersion].every(s=>typeof s==='string'&&s.trim()))
        throw Error('Invalid owner endpoint');
    async function active(signal:AbortSignal){
        signal.throwIfAborted();
        const binding=await host.resolve(scope.connection,signal);
        signal.throwIfAborted();
        if(!binding||binding.tenant!==scope.tenant||binding.agent!==scope.agent||
           binding.revision!==scope.revision||binding.grantVersion!==scope.grantVersion||
           binding.origin!==scope.origin)return null;
        return binding;
    }
    return {
        authorized:async signal=>!!await active(signal),
        async send(path,init){
            const signal=init.signal??AbortSignal.timeout(45000);
            const binding=await active(signal);
            if(!binding)throw Error('Owner connection revoked');
            if(path!=='/models'&&path!=='/chat/completions')throw Error('Invalid resource');
            const completion=path==='/chat/completions';
            if(completion&&typeof init.body!=='string')throw Error('Invalid model request');
            const response=await binding.send(new URL('/v1'+path,origin),{
                method:completion?'POST':'GET',redirect:'error',signal,credentials:'omit',cache:'no-store',
                ...(completion?{headers:{'content-type':'application/json'},body:init.body}:{}),
            });
            if(response.redirected||response.status>=300&&response.status<400||
               response.url&&new URL(response.url).origin!==scope.origin){
                await response.body?.cancel();throw Error('Owner endpoint redirected');
            }
            return response;
        },
    };
}
