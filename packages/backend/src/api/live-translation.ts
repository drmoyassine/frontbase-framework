import type {PageLayoutData} from '@frontbase/edge-core';
import {homepageDisplayLayout,homepageDisplayFields,applyHomepageDisplayFields,translationUnitId,translationUnitIdForScope,messageSourceFingerprint,messageSourceFingerprintFromFields,
    type CurrentTranslationValue,type DisplaySurfacePlan,type DisplayField,type MessageUnit,type LocalizationScope,type TranslationBatchReader} from '@frontbase/edge-core/localization';
import {translationDisplayText} from './translation-inputs.js';
import type {DbRunner} from '@frontbase/edge-infra';
import {translationContextFingerprint,validatePlainRevision,type PersistenceChange} from '@frontbase/edge-core/localization';
import {configuredTranslationStorage,type TranslationStorageHost} from './translation-storage.js';
import {displayFieldKey,displayTranslationUnit,preparedTranslationIds,type LiveDisplayField,type TranslationIdentityPlan} from './live-translation-identities.js';

export {displayTranslationUnit,type LiveDisplayField} from './live-translation-identities.js';

const identityIds=new Map<string,string>();

type PublicReader=Pick<TranslationBatchReader,'readMany'|'readCurrentMany'|'readCurrentHeads'>;

function checkHead(scope:LocalizationScope,locale:string,id:string,
    head:NonNullable<CurrentTranslationValue['head']>,source:NonNullable<CurrentTranslationValue['source']>){
    if(head.scope.tenantId!==scope.tenantId||head.scope.projectId!==scope.projectId||
        source.unit.scope.tenantId!==scope.tenantId||source.unit.scope.projectId!==scope.projectId||
        head.unitId!==id||head.locale!==locale)throw Error('live_translation_scope_mismatch');
}

/** One configured storage connection, publication and locale per render.
 * A current sparse read includes confirmed absences. Keep the first 1,000
 * slots only. Each occurrence still verifies the current source fingerprint. */
export function requestTranslationReader(reader:PublicReader,scope:LocalizationScope,locale:string,
    work?:import('./live-serving-work.js').ServingWork):PublicReader{
    if(!reader.readCurrentHeads)return reader;
    const heads=new Map<string,CurrentTranslationValue|undefined>();
    return {
        readMany:reader.readMany.bind(reader),
        async readCurrentHeads(target,ids,language){
            if(target.tenantId!==scope.tenantId||target.projectId!==scope.projectId||language!==locale)
                throw Error('live_translation_scope_mismatch');
            if(!ids.length||ids.length>500||new Set(ids).size!==ids.length)throw Error('live_translation_response_invalid');
            const missing=ids.filter(id=>!heads.has(id));
            if(work)work.translationUnitsReused+=ids.length-missing.length;
            let fresh:Map<string,CurrentTranslationValue>|undefined;
            if(missing.length){
                if(work)work.translationBatches++;
                // The storage adapter validates all requested IDs and scope before
                // returning. No rejected RPC populates this request's snapshot.
                fresh=await reader.readCurrentHeads!(target,missing,language);
                const expected=new Set(missing);
                for(const [id,{head,source}] of fresh){
                    if(!expected.has(id)||!head||!source)throw Error('live_translation_response_invalid');
                    checkHead(scope,locale,id,head,source);
                }
                for(const id of missing)if(heads.size<1000)heads.set(id,fresh.get(id));
            }
            const result=new Map<string,CurrentTranslationValue>();
            for(const id of ids){
                const value=fresh?.get(id)??heads.get(id);
                if(value)result.set(id,value);
            }
            return result;
        },
    };
}

/** Bounded current-head read. No page release, capture hash, pinned revision or saved text fallback.
 * Fields configured to retain approval survive source edits. Other copy requires a fresh fingerprint. */
export async function localizeLiveLayout(input:PageLayoutData,options:{
    scope:LocalizationScope;pageId:string;sourceLocale:string;locale:string;
    reader:PublicReader;menuFields?:LiveDisplayField[];plan?:DisplaySurfacePlan;identityPlan?:TranslationIdentityPlan;
    resolvedFields?:(fields:LiveDisplayField[])=>void;
    /** Resolve detached choice labels without patching a page layout. */
    fieldsOnly?:boolean;
    /** The published directory maps its institution summary and tagline to one column. */
    preferInstitutionTagline?:boolean;
    /** Authored record field policy provided by the tenant-scoped reader. */
    recordTranslation?:(record:NonNullable<DisplayField['record']>,field:string)=>'source'|'retain'|undefined;
}):Promise<PageLayoutData>{
    const layout=homepageDisplayLayout(input);
    if(options.locale===options.sourceLocale)return layout;
    const menuFields=options.menuFields??[];
    let fields:LiveDisplayField[]=options.fieldsOnly ? [] : homepageDisplayFields(layout,options.plan,{includeInlineRecordTitles:true,applyRecordReadPolicies:true});
    if(menuFields.length){
        const claimed=new Set(menuFields.map(field=>JSON.stringify([field.blockId,field.path])));
        fields=fields.filter(field=>!claimed.has(JSON.stringify([field.blockId,field.path]))).concat(menuFields);
    }
    const disposition=(field:LiveDisplayField)=>field.record&&options.recordTranslation?.(field.record,field.fieldKey??field.path.at(-1)??'');
    if(options.recordTranslation)fields=fields.filter(field=>disposition(field)!=='source');
    if(fields.length>500)throw Error('live_translation_surface_limit');
    if(!fields.length){options.resolvedFields?.(fields);return layout;}
    const prepared=preparedTranslationIds(options.identityPlan,options.scope,options.pageId);
    const pendingIds = new Map<string, Promise<string>>();
    let unitIdFor:ReturnType<typeof translationUnitIdForScope>|undefined;
    const groups=new Map<string,number|number[]>();
    const group=(id:string,index:number)=>{
        const existing=groups.get(id);
        if(existing===undefined)groups.set(id,index);
        else if(typeof existing==='number')groups.set(id,[existing,index]);
        else existing.push(index);
    };
    const pendingFields:Promise<void>[]=[];
    const preferredIds=new Map<number,string>();
    const register=(index:number, field:LiveDisplayField, preferred=false)=>{
        const remember=(id:string)=>{group(id,index);if(preferred)preferredIds.set(index,id);};
        const compiled=!field.menu&&!field.record&&prepared?.get(displayFieldKey(field));
        if(compiled){remember(compiled);return;}
        const unit = displayTranslationUnit(field, options.scope, options.pageId, options.sourceLocale);
        // Cache identities only. Current source and translated text stay request-local.
        const key = JSON.stringify([options.scope, unit.resource]);
        const cached = identityIds.get(key);
        if (cached){remember(cached);return;}
        let pending = pendingIds.get(key);
        if (!pending) {
            pending = (unitIdFor??=translationUnitIdForScope(options.scope))(unit.resource).then(id => {
                if (identityIds.size >= 2048) identityIds.delete(identityIds.keys().next().value!);
                identityIds.set(key, id);
                return id;
            });
            pendingIds.set(key, pending);
        }
        pendingFields.push(pending.then(remember));
    };
    for(const [index,field] of fields.entries()){
        register(index,field);
        if(options.preferInstitutionTagline&&field.record?.connectionId==='frontbase:publication'&&field.record.collection==='institutions'
            &&field.path.includes('initialRows')&&field.path.at(-1)==='summary'){
            register(index,{...field,fieldKey:'tagline'},true);
        }
    }
    if(pendingFields.length)await Promise.all(pendingFields);
    const ids=[...groups.keys()];
    const readHeads=async (batch:string[])=>{
        if(options.reader.readCurrentHeads)return options.reader.readCurrentHeads(options.scope,batch,options.locale);
        // The compatibility adapter still uses ordered slots. Condense them once.
        const rows=await (options.reader.readCurrentMany?.(options.scope,batch,options.locale)??options.reader.readMany(options.scope,batch,options.locale));
        if(rows.length!==batch.length)throw Error('live_translation_response_invalid');
        const result=new Map<string,CurrentTranslationValue>();
        for(const [index,row] of rows.entries())if(row.head&&row.source)result.set(batch[index]!,row);
        return result;
    };
    const heads=ids.length<=500?await readHeads(ids):new Map((await Promise.all([readHeads(ids.slice(0,500)),readHeads(ids.slice(500))])).flatMap(batch=>[...batch]));
    if(!heads.size){options.resolvedFields?.(fields);return layout;}
    const values = new Map<string, string>();
    const matches=new Map<number,string>();
    const resolved=options.resolvedFields&&fields.slice();
    const patchWork:Promise<void>[]=[];
    for (const [id,{head,source}] of heads) {
        const indexes=groups.get(id);
        if(indexes===undefined||!head||!source)throw Error('live_translation_response_invalid');
        checkHead(options.scope,options.locale,id,head,source);
        const currentProof=head.sourceFingerprint===source.fingerprint && head.sourceVersion===source.sourceVersion
            && head.contextFingerprint===source.contextFingerprint;
        // Matching occurrences of the same unit can share the current source proof.
        const fingerprints=new Map<string,Promise<string>>();
        for(const index of typeof indexes==='number'?[indexes]:indexes){
            const field=fields[index]!;
            if(disposition(field)==='retain'||field.retainRecordApproval){
                // Current approval reads are scope-checked above. Preserve approved
                // literal values while source reviewers prepare a replacement.
                const preferred=preferredIds.get(index)===id;
                if((preferred||!matches.has(index))&&typeof head.text==='string'&&head.text.length<=12000&&!/[{}<>]/.test(head.text))
                    matches.set(index,head.text);
                continue;
            }
            if(!currentProof)continue;
            let fingerprint=fingerprints.get(field.text);
            if(!fingerprint){
                // Identity was validated above (or compiled in the verified
                // publication); freshness depends only on these current fields.
                fingerprint=messageSourceFingerprintFromFields({sourceLocale:options.sourceLocale,format:'plain',text:field.text,segmenterVersion:1,placeholders:[]});
                fingerprints.set(field.text,fingerprint);
            }
            patchWork.push(fingerprint.then(current=>{
                if(current!==source.fingerprint)return;
                const preferred=preferredIds.get(index)===id;
                if(preferred||!matches.has(index))matches.set(index,translationDisplayText(field.text,head.text));
            }));
        }
    }
    if (patchWork.length) await Promise.all(patchWork);
    const translated:DisplayField[]=[];
    for(const [index,text] of matches){
        const field=fields[index]!;
        translated.push(field);
        values.set(displayFieldKey(field),text);
        if(resolved)resolved[index]={...field,text};
    }
    if(resolved)options.resolvedFields?.(resolved);
    return values.size&&!options.fieldsOnly?applyHomepageDisplayFields(layout,values,{partial:true,fields:translated}):layout;
}

/** A transaction writes source history and translation heads for the entire editor selection. */
export async function writeLiveRecordTranslations(host:TranslationStorageHost,db:DbRunner,owner:string,pageId:string,sourceLocale:string,locale:string,
    edits:{field:DisplayField;current:string;text:string}[],verifySource:()=>Promise<void>){
    if(locale===sourceLocale||!edits.length||edits.length>100||edits.some(edit=>!edit.field.record))throw Error('record_translation_request_invalid');
    const storage=await configuredTranslationStorage(host,db,owner);
    const pending=new Map<string,{unit:MessageUnit;current:string;text:string;fingerprint:string}>();
    for(const edit of edits){
        const unit=displayTranslationUnit(edit.field,storage.scope,pageId,sourceLocale),id=await translationUnitId(storage.scope,unit.resource),fingerprint=await messageSourceFingerprint(unit);
        const text=translationDisplayText(edit.field.text,edit.text),prior=pending.get(id);
        if (validatePlainRevision(unit,text)) throw Error('record_translation_request_invalid');
        if(prior&&(prior.text!==text||prior.fingerprint!==fingerprint||prior.current!==edit.current))throw Error('conflicting_record_translations');
        pending.set(id,{unit,current:edit.current,text,fingerprint});
    }
    const snapshots = await storage.persistence.readMany(storage.scope, [...pending.keys()], locale);
    const entries = [...pending].map(([id,item],index)=>{
        const prior=snapshots[index]!;
        const fresh=prior.source?.fingerprint===item.fingerprint&&prior.head?.sourceFingerprint===item.fingerprint&&prior.head.sourceVersion===prior.source.sourceVersion&&prior.head.contextFingerprint===prior.source.contextFingerprint;
        const visible=fresh?translationDisplayText(item.unit.text,prior.head!.text):item.unit.text;
        if(visible!==item.current)throw Error('record_translation_changed');
        return {id,item,prior};
    });
    const changes:{unitId:string;expectedVersion:number;change:PersistenceChange}[]=[];
    for (const {id,item,prior} of entries) {
        let source=prior.source;
        let expectedVersion=prior.version;
        if (source?.fingerprint !== item.fingerprint) {
            const context = prior.source?.context ?? {version:1 as const,role:'record-field'};
            source = {
                unit:item.unit,sourceVersion:(prior.source?.sourceVersion??0)+1,fingerprint:item.fingerprint,
                context,contextFingerprint:await translationContextFingerprint(context),
            };
            changes.push({unitId:id,expectedVersion,change:{kind:'source',source}});
            expectedVersion++;
        }
        changes.push({unitId:id,expectedVersion,change:{kind:'revision',revision:{
            version:1,unitId:id,locale,sourceVersion:source.sourceVersion,sourceFingerprint:source.fingerprint,
            contextFingerprint:source.contextFingerprint,expectedHead:prior.head?.revisionId??null,
            revisionId:crypto.randomUUID(),text:item.text,scope:storage.scope,provenance:'manual',
        }}});
    }
    await verifySource();
    await storage.persistence.compareAndSwapMany(storage.scope,changes);
}
