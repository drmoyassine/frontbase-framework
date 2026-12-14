import {useEffect, useState} from 'react';
import {Button} from '@/components/ui/button';
import { registerScreenCheck, type PageTools } from './screenCheck';

export function ScreenCheck(){
    const api=(navigator as Navigator & {modelContext?:PageTools}).modelContext;
    const [session,setSession]=useState<AbortController>();
    const [error,setError]=useState('');
    useEffect(()=>()=>session?.abort(),[session]);
    if(!api?.registerTool)return null;
    function readScreen(){return location.pathname.replace(/^\/(?:frontbase-admin\/)?/,'').split('/')[0]}
    return <div className="space-y-1 text-xs">
        <Button size="sm" type="button" variant="outline" onClick={()=>{
            setError('');
            if(session){session.abort();return;}
            try {
                const registration=registerScreenCheck(api,readScreen(),readScreen);
                registration.signal.addEventListener('abort',()=>setSession(undefined),{once:true});
                setSession(registration);
            }catch { setError('This screen cannot be shared.'); }
        }}>{session?'Stop sharing screen size':'Test WebMCP screen check'}</Button>
        <p>Share only this section name, window dimensions and horizontal overflow with browser agents until this panel closes.</p>
        {error && <p role="alert">{error}</p>}
    </div>;
}
