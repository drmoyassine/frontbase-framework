import {LiveSourceSelector} from '@/components/builder/data-binding/LiveSourceSelector';
import {RecordFieldPicker} from '@/components/builder/data-binding/RecordFieldPicker';
import React, { useState, useEffect } from 'react';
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
import { createInquiryForm, createPublicFormDraft } from '@frontbase/edge-core';
import { FormSubmitActions } from './FormSubmitActions';
import { PublicFormDraftProperties } from './PublicFormDraftProperties';
import { Button } from '@/components/ui/button';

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
    const focusedField = useBuilderStore(s => s.focusedField);

    // Fetch schema when datasource/table changes
    useEffect(() => {
        if (props.publicFormDraft !== undefined || !props.dataSourceId || !props.tableName) {
            setSchema(null);
            return;
        }

        const fetchSchema = async () => {
            setLoadingSchema(true);
            try {
                const response = await fetch(`/api/sync/datasources/${encodeURIComponent(props.dataSourceId)}/tables/${encodeURIComponent(props.tableName)}/schema/${props.binding?.sourceSchema!==undefined?'?schema='+encodeURIComponent(props.binding.sourceSchema):''}`);
                if (response.ok) {
                    const data = await response.json();
                    setSchema(data);
                }
            } catch (error) {
                console.error('Failed to fetch schema:', error);
            } finally {
                setLoadingSchema(false);
            }
        };

        fetchSchema();
    }, [props.publicFormDraft, props.dataSourceId, props.tableName,props.binding?.sourceSchema]);

    // Derived state for current mode (default to create if not set)
    const currentMode = props.recordId !== undefined ? 'edit' : 'create';

    if (type === 'Form' && props.publicFormDraft !== undefined) {
        if(activeTab === 'actions')return <FormSubmitActions value={props.publicFormDraft} onChange={value=>updateComponentProp('publicFormDraft',value)}/>;
        return activeTab === 'general'
            ? <div className="space-y-4"><PublicFormDraftProperties key={componentId} formId={componentId} value={props.publicFormDraft} onChange={value => updateComponentProp('publicFormDraft', value)} /><details><summary>Change form type</summary><p>Converting to a database form removes the public form fields and submission settings from this draft.</p><Button variant="outline" onClick={() => updateComponentProp('publicFormDraft', undefined)}>Convert to database form</Button></details></div>
            : null;
    }

    if (activeTab === 'general') {
        return (
            <div className="max-h-[calc(100vh-250px)] overflow-y-auto px-1 pb-4 space-y-6">
                {type === 'Form' && <div className="flex flex-wrap gap-2">
                    <Button onClick={() => updateComponentProp('publicFormDraft', createInquiryForm())}>Use inquiry form</Button>
                    <Button variant="outline" onClick={() => updateComponentProp('publicFormDraft', createPublicFormDraft())}>Use public form draft</Button>
                </div>}
                {type==='InfoList'?<div className="space-y-4"><LiveSourceSelector binding={props.binding??{componentId,dataSourceId:props.dataSourceId??'',tableName:props.tableName??'',columnOrder:props.fieldOrder??[],columnOverrides:{},pagination:{enabled:false,page:0,pageSize:1},sorting:{enabled:false},filtering:{searchEnabled:false,filters:{}}}} onChange={binding=>useBuilderStore.getState().updateComponent(componentId,{binding,dataSourceId:binding.dataSourceId,tableName:binding.tableName,fieldOrder:binding.columnOrder??[],fieldOverrides:{}})}/>{props.binding&&<RecordFieldPicker binding={props.binding} onChange={binding=>useBuilderStore.getState().updateComponent(componentId,{binding,fieldOrder:binding.columnOrder??[]})}/>}</div>:<>
                {/* Data Source Configuration */}
                <div className="space-y-4">
                    <DataSourceSelector
                        value={props.dataSourceId}
                        onValueChange={(value) => updateComponentProp('dataSourceId', value)}
                    />

                    <TableSelector
                        value={props.tableName}
                        onValueChange={(value) => updateComponentProp('tableName', value)}
                        dataSourceId={props.dataSourceId}
                    />
                </div>

                </>}

                <Separator />

                {/* Mode & Record ID */}
                <div className="space-y-4">
                    {type === 'Form' && (
                        <div className="space-y-2">
                            <Label>Form Mode</Label>
                            <Select
                                value={currentMode}
                                onValueChange={(value) => {
                                    if (value === 'create') {
                                        updateComponentProp('recordId', undefined); // Clear record ID for create mode
                                    } else if (value === 'edit' && !props.recordId) {
                                        updateComponentProp('recordId', ''); // Initialize with empty string to switch mode
                                    }
                                }}
                            >
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="create">Create New Record</SelectItem>
                                    <SelectItem value="edit">Edit Existing Record</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    )}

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
                                value={props.recordId || ''}
                                onChange={(e) => updateComponentProp('recordId', e.target.value || undefined)}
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
