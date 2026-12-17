import {noteSubjectRule,attributionCheck,evidenceTerms,requestedField,locationParaphrase,lookupCues,evidenceSubject,durationValues,workTrip} from './noteEvidence';
import type { OfflineStore } from '../../../../frontagent/src/offline/client';
import { currentWorkspaceOffline } from '../../../../frontagent/src/offline/client';
import { onDeviceScopeRevoked } from './deviceScope';
import type { TurnQuery } from './miniLM';
import { usableNote } from './personalNotes';
import type { NotePolicy, Pick } from './workspaceDiscovery';

// The hot index belongs to one unlocked workspace. An explicitly prepared
// store also seals private note vectors. Never use the public catalog index.
const capacity = 1024;
const batchSize = 16;
const dimension = 384;
type Cache = Map<string,Float32Array>;
let scopes = new WeakMap<OfflineStore, Cache>();
function revoke() { scopes = new WeakMap(); }
onDeviceScopeRevoked(revoke);
if(typeof window !== 'undefined') window.addEventListener('pagehide',revoke);

export type IndexStats = { pool:string[]; encoded:number; pending:number; retained:number; best?:number; second?:number; confirmation?:{leader:number;second:number;agreed:boolean} };
type Entry = { row:Pick; digest:string; hits:number; similarity:number; supported?:boolean; overlap?:number; matched?:string[] };
const words = (text:string)=>text.toLowerCase().match(/[a-z0-9]+/g)??[];
const ignored = new Set('the and how you for can from are this that what when where does who should which would will with'.split(' '));

function dot(a:Float32Array,b:Float32Array){
    let sum=0;
    for(let i=0;i<dimension;i++)sum+=a[i]*b[i];
    return sum;
}
function valid(v?:Float32Array):v is Float32Array{
    return v instanceof Float32Array && v.length===dimension && Math.abs(dot(v,v)-1)<0.001;
}

// A topical match can still be missing the requested attribute. These English
// checks reject unsupported fields, never invent values or grant access.
function plausible(query:string,body:string){
    if(/\bhow long\b/.test(query) && !/\b(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|indefinitely|forever)\b/.test(body))return false;
    if(/\b(?:how much|price|cost|fees?|budget|limit|deposit|charge)\b/.test(query)
        && !/(?:\d|[$£€]|\b(?:zero|free|none|no charge)\b)/.test(body))return false;
    if(/\b(?:url|link)\b/.test(query)&&!/(?:https?:\/\/|www\.|\w+\.[a-z]{2,})/.test(body))return false;
    if(/\bwhere\b/.test(query)&&!/\b(?:at(?!\s+\d+\s*(?:am|pm)\b)|in|on|inside|near|by|to|location|address|outside|under)\b/.test(body))return false;
    if(/\bwhen\b/.test(query)&&!/\b(?:\d+|date|time|today|tomorrow|yesterday|daily|weekly|morning|afternoon|evening|\w+day|january|february|march|april|may|june|july|august|september|october|november|december)\b/.test(body))return false;
    // Don't generalize a note across explicit constraints it never mentions.
    const qualifiers=query.match(/\b(?:weekdays?|weekends?|online|offline|automatic|manual|size|weight|minimum|maximum|monthly|international|domestic)\b/g);
    const terms=new Set(words(body));
    return !qualifiers || qualifiers.every(t=>terms.has(t));
}

// Apply evidence checks before either top-eight list or the similarity margin.
// A note without an answer can still disambiguate the subject. For example,
// "indigo bus" and "bus leaves" overlap equally but establish different facts.
function eligible(query:string,rows:Entry[],role:boolean){
    const ids=query.toLowerCase().match(/\b[a-z]+[-_]\d[\w-]*\b/g);
    const specificity=role||ids?0:rows.reduce((n,r)=>Math.max(n,r.overlap??0),0);
    const constraints=new Set<string>();
    // One generic match in an unsupported note (e.g. "products") need
    // not exclude a paraphrase with no literal overlap ("broken items").
    // A tie on different explicit terms is a real ambiguity.
    // If a named subject is prominent only in a wrong-field record,
    // prevent a much weaker record from supplying a neighboring value.
    const bestSupported=rows.reduce((n,r)=>r.supported?Math.max(n,r.similarity):n,0);
    const contested=specificity>=2 || (specificity===1&&rows.some(r=>r.supported&&r.overlap===1));
    // In "rent a boat", a note mentioning only "rent" cannot resolve
    // the subject. Use the final noun phrase as a conservative tie breaker.
    const subject=evidenceTerms(query.split(/\b(?:a|an|the|my|our|your)\b/i).at(-1)??query);
    for(const r of rows){
        const explicit=specificity===1&&r.similarity>=0.50&&r.similarity-bestSupported>=0.10;
        if((contested||explicit)&&!r.supported&&r.overlap===specificity){
            for(const token of r.matched??[])if(subject.has(token))constraints.add(token);
        }
    }
    // Weak paraphrases about the speaker need corroboration. In particular
    // don't turn someone else's asset or an unrelated duration into a personal
    // fact just because no stronger value of the same type was found.
    const personal=!role&&!ids&&/\b(?:my|mine)\b/i.test(query);
    const action=!role&&!ids&&/^where did I\b/i.test(query.trim());
    const actorMatch=action&&rows.some(r=>r.supported&&r.similarity>=0.38&&/^I\b/i.test(r.row.description));
    return rows.filter(r=>{
        if(!r.supported)return false;
        if(!r.overlap){
            const quote=r.row.description.slice(0,120);
            if(personal&&r.similarity<0.5&&!/\b(?:i|my|mine)\b/i.test(quote))return false;
            if(actorMatch&&!/^I\b/i.test(quote))return false;
        }
        if(ids){
            const tokens=r.row.description.slice(0,120).toLowerCase().match(/[\w-]+/g);
            return ids.every(id=>tokens?.includes(id));
        }
        if(specificity>=2&&r.overlap!==specificity)return false;
        for(const term of constraints)if(!r.matched?.includes(term))return false;
        return true;
    });
}

// Negative evidence matters even after a candidate passes a field test.
// Never substitute another row if the proposed winner fails this check.
function contestedSource(query:string,focus:Set<string>,rows:Entry[],proposal:Pick){
    const source=rows.find(r=>r.row.localKey===proposal.localKey);
    if(!source)return true;
    const matched=source.matched??[];
    if(focus.size&&matched.length===focus.size)return false;
    const phrase=query.split(/\b(?:a|an|the|my|our|your)\b/i);
    const words=phrase.length>1?[...evidenceTerms(phrase.at(-1)!)].filter(t=>focus.has(t)):[];
    const qualifier=words.length>=2?words[0]:undefined;
    return rows.some(r=>{
        if(r===source||r.supported||!r.matched?.length)return false;
        // The question names a specific item. A lower-ranked value from
        // a different record cannot fill in the missing attribute.
        if(r.similarity>=0.50&&r.similarity>source.similarity+0.05&&r.matched.length>=matched.length)return true;
        // A matching suffix alone (e.g. "budget report") can hide a
        // conflicting modifier ("north" versus "south").
        return !!qualifier && r.similarity>=0.38 && r.matched.includes(qualifier)
            && !matched.includes(qualifier) && words.slice(1).some(t=>matched.includes(t));
    });
}

function select(query:string,rows:Entry[],rule:'index'|'hybrid'|'field'|'role'){
    const evidence=rule==='field'||rule==='role';
    const nearest=[...rows].sort((a,b)=>b.similarity-a.similarity).slice(0,8);
    const literal=rows.filter(r=>r.hits>0).slice(0,8);
    const pool=[...new Set([...nearest,...literal])];
    const q=query.toLowerCase();
    const ids=q.match(/\b[a-z]+[-_]\d[\w-]*\b/g);
    // Role checks already require every normalized subject and relation term
    // in one sentence. Raw overlap would favor a negated active clause over
    // a supported passive one ("reviews" versus "reviewed by").
    const maxHits=rule==='field'?rows.reduce((n,r)=>Math.max(n,r.overlap??0),0):0;
    const best=nearest[0]?.similarity??0;
    const margin=best-(nearest[1]?.similarity??0);
    const found=pool.flatMap(r=>{
        if(rule==='index')return r.similarity>=0.45 ? [{...r.row,relevance:r.similarity}] : [];
        const body=r.row.description.slice(0,120).toLowerCase();
        if(evidence){
            if(!r.supported)return [];
            // Don't borrow an attribute from a less specific neighboring record.
            if(!ids && maxHits>=2 && (r.overlap??0)<maxHits)return [];
        }else if(!plausible(q,body))return [];
        if(ids?.length){
            const tokens=body.match(/[\w-]+/g);
            if(!ids.some(id=>tokens?.includes(id)))return [];
            return [{...r.row,relevance:1}];
        }
        // Drop weak or contested matches. For short models don't fill a
        // second slot with a distant neighbor.
        if(r.similarity<best-0.05)return [];
        const strong=r.similarity>=0.50;
        const distinct=r.similarity>=0.38 && margin>=0.10;
        return strong||distinct ? [{...r.row,relevance:r.similarity}] : [];
    });
    return {pool,found,nearest};
}

export async function lookupNotes(db:OfflineStore,query:string,rows:Pick[],signal:AbortSignal,
    turn:TurnQuery,mode:NonNullable<NotePolicy['index']>,observe?:(info:IndexStats)=>void,prepare=false,onConflict?:()=>void):Promise<Pick[]|undefined>{
    const evidence=mode==='evidence'||mode==='grounded';
    if(!rows.length){scopes.delete(db);return [];}
    if(!query.trim())return [];
    const terms=new Set(words(query).filter(t=>t.length>2&&!ignored.has(t)));
    if(!terms.size)return [];
    if(!scopes.has(db))scopes.set(db,new Map());
    const cache=scopes.get(db)!;
    function guard(){
        signal.throwIfAborted();
        if(currentWorkspaceOffline()!==db || scopes.get(db)!==cache)throw Error('Workspace changed during note retrieval.');
    }
    guard();
    const {adviseWorkspaceTurn,catalogDigest}=await import('./miniLM');
    const unique=new Map<string,Entry>();
    const field=evidence?requestedField(query,mode==='grounded'):undefined;
    const attribution=mode==='grounded'?attributionCheck(query):undefined;
    const grounded=mode==='grounded';
    const subject=grounded?evidenceSubject(query):query;
    const subjectRule=grounded?noteSubjectRule(query):undefined;
    const focus=evidence?evidenceTerms(subject):undefined;
    const deadline=grounded&&/^\s*(?:when|what time|what day)\b.*\bdue\??\s*$/i.test(query);
    const cues=grounded?lookupCues(query):undefined;
    const borrow=grounded && /^\s*where can (?:i|we|you) (?:borrow|rent|hire|check out)\b/i.test(query);
    // Limit the number of outstanding digest operations. Blank labels keep display order out of the embedding.
    for(let offset=0;offset<rows.length;offset+=64){
        guard();
        const batch=rows.slice(offset,offset+64);
        const keys=await Promise.all(batch.map(row=>catalogDigest('private-note',{name:'',description:row.description})));
        batch.forEach((row,i)=>{
            if(!row.description.trim()||unique.has(keys[i]))return;
            const tokens=new Set(words(row.description));
            const hits=[...terms].filter(t=>tokens.has(t)).length;
            const entry:Entry={row,digest:keys[i],hits,similarity:-1};
            if(focus){
                const excerpt=row.description.slice(0,120);
                const present=evidenceTerms(excerpt);
                const matched=[...focus].filter(t=>present.has(t));
                // A period can qualify a shared subject. It cannot establish
                // identity by itself ("annual fee" vs "yearly conference").
                if(grounded&&matched.length){
                    for(const [term,alias] of [['annual','yearly'],['yearly','annual']]){
                        if(focus.has(term)&&present.has(alias)&&!present.has(term))matched.push(term);
                    }
                }
                entry.overlap=matched.length;
                if(mode==='grounded'&&matched.length)entry.matched=matched;
                entry.supported=attribution?attribution(excerpt):field?field.test(excerpt):plausible(query.toLowerCase(),excerpt.toLowerCase());
                // A single shared noun in a multi-word topic is insufficient
                // to borrow another entity's deadline or schedule.
                if(deadline&&focus.size>=2&&matched.length===1)entry.supported=false;
                // Storage of an already borrowed object does not establish
                // where one can obtain a loan.
                if(borrow&&!/\b(?:borrow|rent|hire|check out|loan|rental|pick up)\b/i.test(excerpt))entry.supported=false;
                if(subjectRule){
                    entry.supported=entry.supported && subjectRule(excerpt);
                    if(entry.supported){
                        entry.matched=[...focus];
                        entry.overlap=focus.size;
                    }
                }
                // Use field cues to break cold ties even without lexical overlap.
                entry.hits=(subjectRule&&entry.supported?terms.size+1:0)+entry.overlap+(entry.supported&&field?0.5:0)+(entry.supported&&cues?cues(excerpt):0);
            }
            unique.set(keys[i],entry);
        });
    }
    guard();
    // Deletions and edits disappear before scoring, even if the encoder subsequently fails.
    for(const digest of cache.keys())if(!unique.has(digest))cache.delete(digest);
    const ids=query.toLowerCase().match(/\b[a-z]+[-_]\d[\w-]*\b/g);
    if(ids)for(const e of unique.values()){
        const tokens=e.row.description.toLowerCase().match(/[\w-]+/g);
        if(ids.some(id=>tokens?.includes(id)))e.hits+=terms.size+1;
    }
    const ranked=[...unique.values()].sort((a,b)=>b.hits-a.hits || a.digest.localeCompare(b.digest));
    if(db.noteVectorSyncEnabled){
        const pending=ranked.filter(r=>!cache.has(r.digest)&&r.row.localKey).slice(0,capacity-cache.size);
        for(let start=0;start<pending.length;start+=64){
            const page=pending.slice(start,start+64);
            const saved=await db.readNoteVectors(page.map(r=>r.row.localKey!));
            guard();
            for(const r of page){
                const match=saved.get(r.row.localKey!);
                if(match?.digest===r.digest && valid(match.vector))cache.set(r.digest,match.vector);
            }
        }
    }
    // Compare all matching sources, including unencoded notes and scores
    // below the semantic shortlist. Keep incompatible facts out of prefill.
    const durationQuery=grounded&&/^\s*how long\b/i.test(query);
    const conflicts=(picks:Pick[])=>new Set(picks.flatMap(row=>durationValues(row.description,subjectRule))).size>1;
    const conflicting=!!(durationQuery && subjectRule && conflicts(ranked.filter(r=>r.supported).map(r=>r.row)));
    const missing=ranked.filter(r=>!cache.has(r.digest));
    const fill=missing.slice(0,prepare?capacity-cache.size:batchSize);
    if(prepare&&!fill.length){
        observe?.({pool:[],encoded:0,pending:0,retained:cache.size});
        return [];
    }
    let vector:Float32Array|undefined;
    const recent=new Map<string,Float32Array>();
    // The first iteration also obtains the query embedding on an all-hit turn.
    for(let i=0;i<Math.max(1,fill.length);i+=batchSize){
        guard();
        const batch=fill.slice(i,i+batchSize);
        const keys=batch.map(({row},n)=>({name:String(n),description:row.description.slice(0,200),contentOnly:true}));
        const advice=await adviseWorkspaceTurn(query,keys,AbortSignal.any([signal,AbortSignal.timeout(4000)]),'private-index',undefined,turn);
        guard();
        vector=advice?.queryVector;
        const fresh=advice?.persisted?.entries;
        if(!valid(vector)||!fresh||fresh.length!==batch.length||!fresh.every(valid)){
            if(!focus)return;
            // An unavailable encoder must not admit partial keyword matches.
            const literal=ranked.filter(r=>subject===query && r.supported && r.overlap===focus.size && focus.size>0
                && (!ids||ids.every(id=>r.row.description.slice(0,120).toLowerCase().match(/[\w-]+/g)?.includes(id))));
            if(conflicting || (durationQuery && conflicts(literal.map(r=>r.row)))){
                onConflict?.();
                return [];
            }
            return literal.slice(0,2).map(r=>({...r.row,relevance:0.44}));
        }
        if(db.noteVectorSyncEnabled && batch.length){
            await db.saveNoteVectors(batch.flatMap((r,n)=>r.row.localKey
                ? [{key:r.row.localKey,digest:r.digest,vector:fresh[n]}] : []),signal);
            guard();
        }
        batch.forEach((r,n)=>{
            if(cache.size<capacity)cache.set(r.digest,fresh[n]);
            else recent.set(r.digest,fresh[n]);
        });
    }
    if(!vector)return;
    if(prepare){
        observe?.({pool:[],encoded:fill.length,pending:0,retained:cache.size});
        return [];
    }
    for(const r of ranked){
        const v=cache.get(r.digest)??recent.get(r.digest);
        if(v)r.similarity=dot(vector,v);
    }
    const rule=mode==='grounded' ? (attribution?'role':'field') : mode==='evidence'?'field':mode;
    const candidates=subjectRule?ranked.filter(r=>r.supported):
        grounded?eligible(query,ranked,!!attribution):ranked;
    const {pool,found,nearest}=select(query,candidates,rule);
    if(conflicting || (durationQuery && !subjectRule && conflicts(found))){
        onConflict?.();
        found.length=0;
    }
    // Require agreement on the leading record for location rephrasings.
    // Only rescore if the original field has a nontrivial, distinct leader.
    const first=nearest[0],runner=nearest[1];
    const gap=(first?.similarity??0)-Math.max(0,runner?.similarity??0);
    const uncertain=grounded&&!found.length&&!ids;
    const trip=uncertain&&first?.similarity<0.38?workTrip(query):undefined;
    const alternate=trip??(uncertain && first?.similarity>=0.30 && gap>=0.01
        ?locationParaphrase(query):undefined);
    let confirmation:IndexStats['confirmation'];
    if(alternate){
        const check=await adviseWorkspaceTurn(alternate,[],AbortSignal.any([signal,AbortSignal.timeout(4000)]),'private-index');
        guard();
        const next=check?.queryVector;
        if(valid(next)){
            let leader=-1,second=0,chosen=first;
            for(const row of candidates){
                const v=cache.get(row.digest)??recent.get(row.digest);
                if(!v)continue;
                const score=dot(next,v);
                if(trip&&score>leader){
                    second=Math.max(second,leader);
                    chosen=row;
                    leader=score;
                }else if(!trip&&row===first)leader=score;
                else second=Math.max(second,score);
            }
            const excerpt=chosen.row.description.slice(0,120);
            const agreed=trip
                ?leader>=0.50 && leader-second>=0.10 && /\bcommut(?:e|ing)\b/i.test(excerpt)
                    && !/\bto (?!work\b|(?:the |my |our )?(?:office|workplace|job)\b)/i.test(excerpt)
                :leader>=0.38 && leader>second && gap+(leader-second)>=0.10;
            confirmation={leader,second,agreed};
            if(agreed)found.push({...chosen.row,relevance:trip?leader:first.similarity});
        }
    }
    if(grounded&&focus&&!ids&&!attribution&&found.length){
        const winner=found.reduce((a,b)=>a.relevance>=b.relevance?a:b);
        // The lower distinct-match threshold requires independent field
        // evidence. Untyped answers need the stronger similarity threshold.
        if((!field&&winner.relevance<0.50)||contestedSource(query,focus,ranked,winner))found.length=0;
    }
    observe?.({pool:pool.map(r=>r.row.localKey!),encoded:fill.length,confirmation,
        pending:Math.min(capacity,unique.size)-cache.size,retained:cache.size,
        best:nearest[0]?.similarity,second:nearest[1]?.similarity});
    return found.sort((a,b)=>b.relevance-a.relevance).slice(0,2);
}

// Explicit maintenance only. A chat turn never waits for the entire bank. Take
// one local snapshot and reuse it across batches. Foreground retrieval always
// reloads eligible rows, prunes missing hashes and rechecks chosen excerpts.
export async function prepareNoteIndex(db:OfflineStore,signal:AbortSignal,options?:{sync:boolean}){
    signal.throwIfAborted();
    const initial=scopes;
    if(currentWorkspaceOffline()!==db)throw Error('Workspace changed before preparation.');
    if(options?.sync){
        // An unlocked offline store can still prepare notes. Only a fresh
        // authenticated sync may exchange vectors with another device.
        await db.sync().catch(()=>{signal.throwIfAborted();});
        signal.throwIfAborted();
        if(initial!==scopes||currentWorkspaceOffline()!==db)throw Error('Workspace changed during sync.');
        db.enableNoteVectors();
        if(db.verified)await db.syncNoteVectors(64,signal);
    }
    const snapshot=await db.list<{text:string}>('memory','recall');
    signal.throwIfAborted();
    if(initial!==scopes||currentWorkspaceOffline()!==db)throw Error('Workspace changed during preparation.');
    const rows=snapshot.filter(r=>usableNote(r.value)).map(({key,value})=>({
        category:'Notes',localKey:key,name:'',description:value.text,
    }));
    if(!rows.length){scopes.delete(db);return 0;}
    let encoded:number|undefined;
    const text='Prepare local notes';
    await lookupNotes(db,text,rows,signal,{text},'hybrid',stats=>{encoded=stats.encoded;},true);
    if(encoded===undefined)throw Error('Note preparation interrupted.');
    if(options?.sync && encoded && db.verified){
        await db.syncNoteVectors(64,signal);
        signal.throwIfAborted();
        if(initial!==scopes||currentWorkspaceOffline()!==db)throw Error('Workspace changed during sync.');
    }
    return encoded;
}

export function releaseNoteIndex(db:OfflineStore){scopes.delete(db);}
