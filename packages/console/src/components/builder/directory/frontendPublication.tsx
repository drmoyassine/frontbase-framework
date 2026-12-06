import React from 'react';
import {createRoot} from 'react-dom/client';
import {SingleLayoutReview} from './SingleLayoutReview';

export function reviewLayout(dock:HTMLElement,pageId:string,path:string,arabic:boolean):Promise<void>{
    const host=document.createElement('div');
    dock.append(host);
    const shadow=host.attachShadow({mode:'open'});
    const style=document.createElement('style');
    style.textContent=`
dialog{box-sizing:border-box;width:min(42rem,calc(100% - 2rem));max-height:90dvh;overflow:auto;margin:auto;padding:1.25rem;border:1px solid #cbd5e1;border-radius:12px;background:white;color:#172033;font:16px/1.5 system-ui;box-shadow:0 16px 64px #0003}
dialog::backdrop{background:#10182880}h2{margin:0;font-size:1.2rem}header{display:flex;justify-content:space-between;gap:1rem;align-items:center;margin-bottom:1rem}
button{cursor:pointer;font:inherit}header button{border:0;background:transparent;color:inherit}
`;
    const dialog=document.createElement('dialog');
    dialog.dir=arabic?'rtl':'ltr';dialog.lang=arabic?'ar':'en';
    const header=document.createElement('header'),heading=document.createElement('h2'),close=document.createElement('button');
    heading.id='review-title';heading.textContent=arabic?'مراجعة النشر':'Review publication';
    dialog.setAttribute('aria-labelledby',heading.id);
    close.type='button';close.textContent=arabic?'إغلاق':'Close';close.autofocus=true;
    header.append(heading,close);
    const content=document.createElement('div');
    dialog.append(header,content);shadow.append(style,dialog);
    const root=createRoot(content);
    return new Promise(resolve=>{
        close.onclick=()=>dialog.close();
        dialog.oncancel=event=>{if(close.disabled)event.preventDefault();};
        dialog.onclose=()=>{root.unmount();host.remove();resolve();};
        dialog.showModal();
        root.render(<SingleLayoutReview pageId={pageId} path={path} arabic={arabic} onPublishing={busy=>{close.disabled=busy;}}/>);
    });
}
