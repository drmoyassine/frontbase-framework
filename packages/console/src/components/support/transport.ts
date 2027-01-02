import {client} from '@/client/client.gen';
import {projectRequest} from '@/lib/cloudProject';
export const field='block w-full min-w-0 rounded-md border bg-background px-3 py-2 text-sm';
export async function request<T>(op:string,input?:unknown,guest?:string,kit?:string):Promise<T>{
    const url=guest===undefined?'/api/support':'/api/public/support/access';
    if(guest===undefined){
        const {status,data}=await client.instance.post<T>(url,{op,input,kit},{validateStatus:()=>true});
        if(status!==200||!data||typeof data!=='object')throw new Error((data as {detail?:string})?.detail||'Support unavailable. Check My tickets before retrying.');
        return data;
    }
    const options:RequestInit={method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',...(guest?{'X-Support-Session':guest}:{})},body:JSON.stringify({op,input,kit})};
    const res=await fetch(url,projectRequest(url,options)??options);
    const value=await res.json().catch(()=>null);
    if(!res.ok||!value)throw new Error(value?.detail||'Support unavailable. Check My tickets before retrying.');
    return value;
}
