/** Expiry stops retrieval. Explicit deletion removes the note and its one
 * undo revision. The offline store encrypts the whole record for sync. */
export type NoteSnapshot={text:string;time:number;expiresAt?:number};
export type PersonalNote=NoteSnapshot & {previous?:NoteSnapshot};

export function usableNote(note:unknown,now=Date.now()):note is PersonalNote {
    const n=note as PersonalNote|undefined;
    return typeof n?.text==='string' && !!n.text.trim() &&
        (n.expiresAt===undefined || Number.isSafeInteger(n.expiresAt) && n.expiresAt>now);
}

export function reviseNote(previous:PersonalNote|undefined,text:string,duration:string,now=Date.now()):PersonalNote{
    if(!text.trim()||text.length>500)throw Error('Enter a note of up to 500 characters.');
    const value:PersonalNote={text:text.trim(),time:now};
    if(duration==='keep'){
        if(previous?.expiresAt!==undefined)value.expiresAt=previous.expiresAt;
    }else if(['0','1','7','30'].includes(duration))value.expiresAt=now+Number(duration)*86400000;
    else if(duration!=='always')throw Error('Choose a valid time limit.');
    // Lifetime changes must not consume the one text undo slot.
    const prior=previous?.text===value.text?previous.previous:previous;
    if(prior){
        const {text,time,expiresAt}=prior;
        value.previous={text,time,...(expiresAt!==undefined&&{expiresAt})};
    }
    return value;
}
