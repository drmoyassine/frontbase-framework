import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { offlineDraftFields, type PublicFormDraft } from '@frontbase/edge-core';
import { useAuthStore } from '@/stores/auth';
import { useEdgeEngines } from '@/hooks/useEdgeInfrastructure';
import { modelRequest } from '@/components/agent/workspaceModels';

type Props = {form:PublicFormDraft; change(form:PublicFormDraft):void};

export function OfflineDraftSettings(props: Props) {
    const [expanded,setExpanded] = useState(false);
    const {form} = props;
    if (!form.offlineDraft && !offlineDraftFields(form).length) return null;
    return <details onToggle={e => setExpanded(e.currentTarget.open)}>
        <summary>Save for later {form.offlineDraft && '· '+form.offlineDraft.fields.length+' selected'}</summary>
        {expanded && <DraftFields {...props}/>}
    </details>;
}

function DraftFields({form, change}: Props) {
    const tenant = useAuthStore(s => s.tenant?.id ?? s.user?.tenant_id ?? s.user?.tenant_slug);
    const {data:engines = []} = useEdgeEngines();
    const engine = engines.find(e => e.is_system && e.is_active);
    const {data, isError} = useQuery<{profiles:{id:string; name:string}[]}>({
        queryKey:['edge-agent-profiles',tenant,engine?.id,true],
        queryFn:()=>modelRequest('/api/edge-engines/'+encodeURIComponent(engine!.id)+'/agent-profiles'),
        enabled:!!engine, retry:false,
    });
    const [choice,setProfile] = useState('');
    const profileId = form.offlineDraft?.profileId ?? choice;
    const options = offlineDraftFields(form);
    const selected = form.offlineDraft?.fields ?? [];
    const inbox = form.offlineDraft?.inboxOnly === true;
    const available = data?.profiles.some(p=>p.id===profileId);
    const invalid = selected.some(name=>!options.some(field=>field.name===name));
    function configure(fields:string[]) {
        change({...form, offlineDraft:fields.length ? {profileId,fields,...(inbox && {inboxOnly:true as const})} : undefined});
    }
    return <div className="space-y-2 py-2">
        <p>Visitors can save selected fields on this device and sync them through a published FrontAgent. Choose ordinary fields only. Sending a signed inquiry requires a connection.</p>
        <label>Visitor profile<select className="block w-full" value={profileId}
            onChange={e=>{setProfile(e.target.value);if(selected.length)configure([]);}}>
            <option value="">Off</option>
            {profileId && !available && <option value={profileId} disabled>Check saved profile</option>}
            {data?.profiles.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        {form.offlineDraft && <label className="block">Delivery
            <select className="block w-full" value={inbox?'inbox':'online'}
                onChange={e=>change({...form,offlineDraft:{profileId,fields:selected,
                    ...(e.target.value==='inbox' && {inboxOnly:true as const})}})}>
                <option value="online">Send inquiry online</option>
                <option value="inbox" disabled={!!form.submission?.workflow}>Personal inbox only</option>
            </select>
            <span className="block text-xs text-muted-foreground">{inbox
                ? 'Only the selected fields appear. A copy syncs to the visitor’s private inbox. Your team receives nothing. Switching off drafts restores online delivery.'
                : form.submission?.workflow ? 'Remove the connected workflow before choosing a personal inbox.' : 'Visitors can save a draft offline and send the full inquiry online.'}</span>
        </label>}
        {!engine && <p>Connect to Local Edge to choose a published profile.</p>}
        {isError ? <p role="status">Could not load profiles. Reconnect and reopen this section.</p> :
            data && !data.profiles.length ? <p>Publish a visitor profile on Local Edge first.</p> : null}
        {invalid && <p role="status">Fields changed. Drafts are paused until you review your selection.</p>}
        {available && <fieldset><legend>Select fields to enable drafts</legend>
            {options.map(f=><label className="block py-1" key={f.name}>
                <input type="checkbox" checked={selected.includes(f.name)} onChange={e=>{
                    const checked=e.target.checked;
                    configure(options.filter(x=>x.name===f.name ? checked : selected.includes(x.name)).map(x=>x.name));
                }}/> {f.label}
            </label>)}
        </fieldset>}
    </div>;
}
