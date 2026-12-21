/**
 * Unique worker keys are also encoded as text. Never add the array index to
 * an unambiguous title. Reserve natural titles before numbering collisions.
 */
export function catalogNames(entries: readonly {name:string}[]) {
    const bases=entries.map(e=>e.name.slice(0,150));
    const used=new Set(bases);
    const next=new Map<string,number>();
    const seen=new Set<string>();
    return bases.map(base=>{
        if (!seen.has(base)) {
            seen.add(base);
            return base;
        }
        let n=next.get(base)??2;
        while (used.has(base+' '+n)) n++;
        next.set(base,n+1);
        return base+' '+n;
    });
}
