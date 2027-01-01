/** Presentation only. Workspace profile resolution and all generation live in the shared chat controller. */
export function draftCard(text:string){
    const body=text.replace(/\s+/g,' ').trim().slice(0,1200);
    return 'root = Card("Draft",'+JSON.stringify(body)+')';
}
