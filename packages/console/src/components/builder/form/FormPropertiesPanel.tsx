import {LiveSourceSelector} from '@/components/builder/data-binding/LiveSourceSelector';
import {RecordFieldPicker} from '@/components/builder/data-binding/RecordFieldPicker';
import React, { useState, useEffect, useId } from 'react';
import { useBuilderStore } from '@/stores/builder';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { FieldConfigurator } from './FieldConfigurator';
import type { ColumnSchema, TableSchema } from '@/types/schema';
import { DataSourceSelector } from '@/components/data-binding/DataSourceSelector';
import { TableSelector } from '@/components/data-binding/TableSelector';
import { createApplicationForm, createConsultationForm, createInquiryForm, publicFormDraftSchema, type PublicFormDraft } from '@frontbase/edge-core';
import { FormSubmitActions } from './FormSubmitActions';
import { PublicFormDraftProperties } from './PublicFormDraftProperties';
import { NativeFormRecords } from './NativeFormRecords';
import { Button } from '@/components/ui/button';
import { SavedFilterEditor } from '@/modules/dbsync/components/SavedFilterEditor';

interface FormPropertiesPanelProps {
    activeTab: string;
    componentId: string;
    props: Record<string, any>;
    updateComponentProp: (key: string, value: any) => void;
    type: 'Form' | 'InfoList';
}

export const FormPropertiesPanel: React.FC<FormPropertiesPanelProps> = ({
    activeTab,
    componentId,
    props,
    updateComponentProp,
    type
}) => {
    const [schema, setSchema] = useState<TableSchema | null>(null);
    const [loadingSchema, setLoadingSchema] = useState(false);
    const [recordError,setRecordError] = useState('');
    const receiptMessageId = useId();
    const focusedField = useBuilderStore(s => s.focusedField);

    // Fetch schema when datasource/table changes
    useEffect(() => {
        if (props.publicFormDraft !== undefined || !props.dataSourceId || !props.tableName) {
            setSchema(null);
            return;
        }

        const controller=new AbortController();
        const fetchSchema = async () => {
            setLoadingSchema(true);
            try {
                const response = await fetch(`/api/sync/datasources/${encodeURIComponent(props.dataSourceId)}/tables/${encodeURIComponent(props.tableName)}/schema/${props.binding?.sourceSchema!==undefined?'?schema='+encodeURIComponent(props.binding.sourceSchema):''}`,{signal:controller.signal});
                if (response.ok) {
                    const data = await response.json();
                    if(controller.signal.aborted)return;
                    setSchema(data);
                    if(type==='Form' && props.configureRecordOnLoad)configureRecord(data);
                }
            } catch (error) {
                console.error('Failed to fetch schema:', error);
            } finally {
                if(!controller.signal.aborted)setLoadingSchema(false);
            }
        };

        fetchSchema();
        return ()=>controller.abort();
    }, [props.publicFormDraft, props.dataSourceId, props.tableName,props.binding?.sourceSchema,props.configureRecordOnLoad]);

    // Derived state for current mode (default to create if not set)
    const currentMode = props.formMode ?? (props.recordId !== undefined ? 'edit' : 'create');

    const draft=props.publicFormDraft as PublicFormDraft|undefined;
    const target=draft?.recordTarget;
    const authoringMode=target?.mode??(draft?.submission?.kind==='application'?'application':
        draft?.submission?.kind==='appointment'?'appointment':draft?'custom':currentMode);
    const changeMode=(next:string)=>{
        const update=useBuilderStore.getState().updateComponent;
        const prior=target?{savedRecordForm:draft}:authoringMode==='application'?{savedApplicationForm:draft}:
            authoringMode==='appointment'?{savedAppointmentForm:draft}:draft?{savedCustomForm:draft}:{};
        if(next==='custom'||next==='application'||next==='appointment'){
            const form=next==='application'?(props.savedApplicationForm??createApplicationForm()):
                next==='appointment'?(props.savedAppointmentForm??createConsultationForm()):(props.savedCustomForm??createInquiryForm());
            update(componentId,{...prior,publicFormDraft:form,configureRecordOnLoad:false});
        }else{
            update(componentId,{formMode:next,configureRecordOnLoad:true,...prior,
                publicFormDraft:undefined,savedEditRecordId:props.recordId??props.savedEditRecordId,
                recordId:next==='create'?undefined:props.recordId??props.savedEditRecordId??''});
        }
    };
    const modeSelector=<label>Form Mode<select className="block w-full" value={target?.mode??(draft?'custom':currentMode)}
        onChange={e=>changeMode(e.target.value)}><option value="create">Create Record</option><option value="edit">Edit Record</option>
        <option value="custom">Custom</option></select></label>;
    const presetSelector=draft && !target && <label>Form preset<select className="block w-full" value={authoringMode}
        onChange={e=>changeMode(e.target.value)}><option value="custom">Custom inquiry</option>
        <option value="application">Program application</option><option value="appointment">Consultation booking</option></select></label>;
    function configureRecord(selected:TableSchema|null=schema) {
        if(!selected || !props.tableName || !props.dataSourceId)return;
        const columns=selected.columns.filter(column=>!column.primary_key && !props.fieldOverrides?.[column.name]?.hidden);
        const fields=columns.map((column):PublicFormDraft['fields'][number]=>{
            const type=String(column.type).toLowerCase();
            const override=props.fieldOverrides?.[column.name];
            return {name:column.name,label:override?.label||column.name,
                required:override?.validation?.required??(!column.nullable && column.default==null),
                type:/bool/.test(type)?'checkbox':/int|numeric|decimal|real|float/.test(type)?'number':type==='date'?'date':'text',
                ...(currentMode==='edit' && {defaultValue:'{{ record.'+column.name+' }}'})};
        });
        const candidate=publicFormDraftSchema.safeParse({version:1,title:props.title||props.tableName,
            submitLabel:props.submitLabel||(currentMode==='edit'?'Save changes':'Create record'),submitAlign:props.submitAlign,
            fields,submission:{kind:'inquiry',receiptMessage:'Record saved.'},recordTarget:{mode:currentMode,
                datasourceId:props.dataSourceId,table:props.tableName,...(currentMode==='edit'&&{collection:props.tableName})}});
        if(!candidate.success){setRecordError(candidate.error.issues.map(issue=>issue.path.join('.')+' — '+issue.message).join(' · '));return;}
        const saved=props.savedRecordForm as PublicFormDraft|undefined;
        const reuse=saved?.recordTarget?.table===props.tableName && saved.recordTarget?.datasourceId===props.dataSourceId && saved.recordTarget?.mode===currentMode;
        useBuilderStore.getState().updateComponent(componentId,{publicFormDraft:reuse?saved:candidate.data,configureRecordOnLoad:false});
    }
    if (type === 'Form' && props.publicFormDraft !== undefined) {
        if(activeTab==='options') return <div className="space-y-4">
            {draft?.submission && <section className="space-y-2">
                <Label htmlFor={receiptMessageId}>On-screen confirmation</Label>
                <Input id={receiptMessageId} aria-describedby={receiptMessageId+'-help'} maxLength={300}
                    value={draft.submission.receiptMessage??''}
                    onChange={e=>updateComponentProp('publicFormDraft',{...draft,
                        submission:{...draft.submission,receiptMessage:e.target.value||undefined}})}/>
                <p id={receiptMessageId+'-help'} className="text-sm text-muted-foreground">
                    Shown after the submission is recorded. Leave blank to use the default message.
                </p>
            </section>}
            {target && draft && target.mode==='create' && <label>Prevent duplicate records by
            <select multiple value={target.uniqueColumns??[]} onChange={e=>{
                const keys=Array.from(e.target.selectedOptions,item=>item.value);
                updateComponentProp('publicFormDraft',{...draft,recordTarget:{...target,uniqueColumns:keys.length?keys:undefined}});
            }}>{draft.fields.filter(field=>field.included!==false && field.required).map(field=><option key={field.name} value={field.name}>{field.label}</option>)}</select>
            Choose required fields covered by one database unique constraint. Clear the selection to use the database defaults.</label>}
            <section><h3>Submission protection</h3>
            {draft?.submission && <label><input type="checkbox" checked={draft.submission.spamTrap!==false}
                onChange={e=>updateComponentProp('publicFormDraft',{...draft,submission:{...draft.submission,spamTrap:e.target.checked}})}/> Block automated submissions that fill the hidden field</label>}
            <p>Frontbase checks the form, origin and field rules on the server. Submissions are limited to 60 per minute per site and 12 per visitor when the host identifies visitors.</p>
            <p>Manage Turnstile in Settings → Security → Bot Protection. Uploaded documents need a clean scan before staff can download them.</p>
            {target && <p>Database writes require a signed-in administrator. Frontbase checks column names and passes values as database parameters.</p>}</section>
            {draft?.submission && draft.submission.kind!=='inquiry' && <NativeFormRecords form={draft} formId={componentId}/>}</div>;
        if(activeTab === 'actions')return <FormSubmitActions value={props.publicFormDraft} onChange={value=>updateComponentProp('publicFormDraft',value)}/>;
        return activeTab === 'general'
            ? <div className="space-y-4">{modeSelector}{presetSelector}{target && draft && <div>{target.table} · Signed-in administrators
                {target.mode==='edit' && <fieldset><legend>Record matching</legend><label>Current record collection<Input value={target.collection??''} onChange={e=>updateComponentProp('publicFormDraft',{...draft,recordTarget:{...target,collection:e.target.value}})}/></label>
                    <p>The current page record must also meet these conditions when the form is saved.</p>
                    <SavedFilterEditor fields={draft.fields.map(field=>field.name)} rules={target.matchFilters??[]} onChange={matchFilters=>updateComponentProp('publicFormDraft',{...draft,recordTarget:{...target,matchFilters}})}/>
                </fieldset>}
                <Button type="button" variant="outline" onClick={()=>useBuilderStore.getState().updateComponent(componentId,{savedRecordForm:draft,publicFormDraft:undefined})}>Change record target</Button></div>}
                <PublicFormDraftProperties key={componentId} formId={componentId} value={props.publicFormDraft} onChange={value => updateComponentProp('publicFormDraft', value)} /></div>
            : null;
    }

    if (activeTab === 'general') {
        return (
            <div className="max-h-[calc(100vh-250px)] overflow-y-auto px-1 pb-4 space-y-6">
                {type==='Form' && <>{modeSelector}<Label>Form title<Input value={props.title??''} onChange={e=>updateComponentProp('title',e.target.value)}/></Label>
                    <Label>Button label<Input value={props.submitLabel??''} placeholder={currentMode==='edit'?'Update':'Create'} onChange={e=>updateComponentProp('submitLabel',e.target.value)}/></Label>
                    <label>Button alignment<select value={props.submitAlign??'end'} onChange={e=>updateComponentProp('submitAlign',e.target.value)}><option value="start">Start</option><option value="center">Center</option><option value="end">End</option></select></label></>}
                {type==='InfoList'?<div className="space-y-4"><LiveSourceSelector binding={props.binding??{componentId,dataSourceId:props.dataSourceId??'',tableName:props.tableName??'',columnOrder:props.fieldOrder??[],columnOverrides:{},pagination:{enabled:false,page:0,pageSize:1},sorting:{enabled:false},filtering:{searchEnabled:false,filters:{}}}} onChange={binding=>useBuilderStore.getState().updateComponent(componentId,{binding,dataSourceId:binding.dataSourceId,tableName:binding.tableName,fieldOrder:binding.columnOrder??[],fieldOverrides:{}})}/>{props.binding&&<RecordFieldPicker binding={props.binding} onChange={binding=>useBuilderStore.getState().updateComponent(componentId,{binding,fieldOrder:binding.columnOrder??[]})}/>}</div>:<>
                {/* Data Source Configuration */}
                <div className="space-y-4">
                    <DataSourceSelector
                        value={props.dataSourceId}
                        onValueChange={(value) => updateComponentProp('dataSourceId', value)}
                    />

                    <TableSelector
                        value={props.tableName}
                        onValueChange={tableName => useBuilderStore.getState().updateComponent(componentId,{tableName,configureRecordOnLoad:type==='Form'})}
                        dataSourceId={props.dataSourceId}
                    />
                </div>

                </>}

                <Separator />

                {/* Mode & Record ID */}
                <div className="space-y-4">
                    {/* Record ID - Only shown in Edit mode or for InfoList */}
                    {(currentMode === 'edit' || type === 'InfoList') && (
                        <div className="space-y-2">
                            <Label>Record ID</Label>
                            <p className="text-xs text-muted-foreground mb-1.5">
                                {type === 'Form'
                                    ? "Bind to a URL param (e.g. {{params.id}}) or variable."
                                    : "ID of the record to display."}
                            </p>
                            <Input
                                value={props.recordId ?? ''}
                                onChange={(e) => updateComponentProp('recordId', e.target.value)}
                                placeholder="e.g. {{params.id}} or 123"
                            />
                        </div>
                    )}
                </div>

                <Separator />

                {/* Show Card Wrapper Option */}
                <div className="flex items-center justify-between">
                    <div className="flex flex-col gap-0.5">
                        <Label>Show Card Wrapper</Label>
                        <span className="text-xs text-muted-foreground">Wrap content in a styled card</span>
                    </div>
                    <Switch
                        checked={props.showCard ?? true}
                        onCheckedChange={(checked) => updateComponentProp('showCard', checked)}
                    />
                </div>

                <Separator />

                {/* Field Configuration */}
                {schema?.columns && (
                    <div className="space-y-2">
                        <Label>Field Configuration</Label>
                        {type==='Form' && <><Button type="button" variant="outline" onClick={()=>configureRecord()}>Configure transactional record form</Button>
                            {recordError && <p role="alert">{recordError}</p>}</>}
                        <FieldConfigurator
                            columns={schema.columns}
                            overrides={props.fieldOverrides || {}}
                            onOverridesChange={(overrides) => updateComponentProp('fieldOverrides', overrides)}
                            order={props.fieldOrder || []}
                            onOrderChange={(order) => updateComponentProp('fieldOrder', order)}
                            focusedField={focusedField}
                            onFocusHandled={() => useBuilderStore.getState().setFocusedField(null)}
                            componentType={type}
                            dataSourceId={props.dataSourceId}
                        />
                    </div>
                )}

                {(!schema && props.tableName && loadingSchema) && (
                    <div className="text-sm text-muted-foreground text-center py-4">Loading schema...</div>
                )}
                {(!schema && !props.tableName) && (
                    <div className="text-sm text-muted-foreground text-center py-4">
                        Select a datasource and table to configure fields.
                    </div>
                )}
            </div>
        );
    }

    if (activeTab === 'options') {
        return (
            <div className="max-h-[calc(100vh-250px)] overflow-y-auto px-1 pb-4 space-y-4">
                {/* Layout option for InfoList */}
                {type === 'InfoList' && (
                    <div className="space-y-2">
                        <Label>Layout</Label>
                        <Select
                            value={props.layout || '2'}
                            onValueChange={(value) => updateComponentProp('layout', value)}
                        >
                            <SelectTrigger>
                                <SelectValue placeholder="Select layout" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="list">Inline List</SelectItem>
                                <SelectItem value="1">1 Column</SelectItem>
                                <SelectItem value="2">2 Columns</SelectItem>
                                <SelectItem value="3">3 Columns</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                )}

                {/* Field Spacing option for InfoList (only when using list layout) */}
                {type === 'InfoList' && props.layout === 'list' && (
                    <div className="space-y-2">
                        <Label>Field Spacing</Label>
                        <Select
                            value={props.fieldSpacing || 'normal'}
                            onValueChange={(value) => updateComponentProp('fieldSpacing', value)}
                        >
                            <SelectTrigger>
                                <SelectValue placeholder="Select spacing" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="compact">Compact</SelectItem>
                                <SelectItem value="normal">Normal</SelectItem>
                                <SelectItem value="relaxed">Relaxed</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                )}

                {type === 'Form' && (
                    <div className="flex items-center justify-between py-2">
                        <div className="flex flex-col gap-0.5">
                            <Label>Show Cancel Button</Label>
                            <span className="text-xs text-muted-foreground">Display a cancel button next to submit</span>
                        </div>
                        <Switch
                            checked={props.showCancel ?? true}
                            onCheckedChange={(checked) => updateComponentProp('showCancel', checked)}
                        />
                    </div>
                )}
            </div>
        );
    }

    if (activeTab === 'actions') {
        return (
            <div className="max-h-[calc(100vh-250px)] overflow-y-auto px-1 pb-4">
                {/* Placeholder for future action config (e.g. redirect after submit) */}
                <div className="text-sm text-muted-foreground text-center py-8 border border-dashed rounded-md bg-muted/20">
                    Submit actions configuration coming soon.
                </div>
            </div>
        );
    }

    return null;
};
