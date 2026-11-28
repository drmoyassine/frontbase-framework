/**
 * FieldSettingsPopover - Inline popover for field settings (displayed near the clicked field).
 * Used by Form and InfoList components in builder mode.
 */

import React, { useState, useEffect } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { FormFieldDialog } from './FormFieldDialog';
import { cn } from '@/lib/utils';

interface FieldSettingsPopoverProps {
    fieldName: string;
    defaultRequired?: boolean;
    focusRequested?: boolean;
    onFocusHandled?: () => void;
    settings: any;
    onSave: (settings: any) => void;
    componentType?: 'Form' | 'InfoList';
    children: React.ReactNode;
    isBuilderMode?: boolean;
    /** FK table name (for dropdown display column feature) */
    fkTable?: string;
    /** Datasource ID for fetching FK columns */
    dataSourceId?: string;
}

export const FieldSettingsPopover: React.FC<FieldSettingsPopoverProps> = ({
    fieldName, defaultRequired = false, focusRequested, onFocusHandled,
    settings = {},
    onSave,
    componentType = 'Form',
    children,
    isBuilderMode = true,
    fkTable,
    dataSourceId
}) => {
    const [open, setOpen] = useState(false);
    const [label, setLabel] = useState(settings?.label || fieldName);
    // For FK fields (fkTable present), default to 'select' not 'text'
    const [type, setType] = useState(settings?.type || (fkTable ? 'select' : 'text'));
    const [typeExplicitlyChanged, setTypeExplicitlyChanged] = useState(false);
    const [width,setWidth]=useState(settings?.width ?? 'full');
    const [required, setRequired] = useState(settings?.validation?.required ?? defaultRequired);
    const [fkDisplayColumn, setFkDisplayColumn] = useState(settings?.fkDisplayColumn || '');
    const [fkColumns, setFkColumns] = useState<string[]>([]);

    // Fetch FK table columns when fkTable is provided
    useEffect(() => {
        if (!fkTable || !open) return;

        const fetchFkColumns = async () => {
            try {
                const endpoint = dataSourceId && dataSourceId !== 'backend'
                    ? `/api/sync/datasources/${dataSourceId}/tables/${fkTable}/schema/`
                    : `/api/database/table-schema/${fkTable}/`;

                const response = await fetch(endpoint);
                if (response.ok) {
                    const result = await response.json();
                    const schema = result.data || result;
                    const cols = (schema.columns || []).map((c: any) => c.name || c.column_name).filter(Boolean);
                    setFkColumns(cols);
                }
            } catch (e) {
                console.warn('Failed to fetch FK columns:', e);
            }
        };

        fetchFkColumns();
    }, [fkTable, dataSourceId, open]);

    useEffect(() => {
        if (focusRequested) { setOpen(true); onFocusHandled?.(); }
    }, [focusRequested, onFocusHandled]);

    // Sync state when settings change
    useEffect(() => {
        setLabel(settings?.label || fieldName);
        // For FK fields, default to 'select' not 'text'
        setType(settings?.type || (fkTable ? 'select' : 'text'));
        setRequired(settings?.validation?.required ?? defaultRequired);
        setFkDisplayColumn(settings?.fkDisplayColumn || '');
        setTypeExplicitlyChanged(false);
    }, [settings, fieldName, fkTable, defaultRequired]);

    // Don't wrap if not in builder mode
    if (!isBuilderMode) {
        return <>{children}</>;
    }

    const handleSave = (updates: Partial<any>) => {
        const newSettings = {
            ...settings,
            ...updates,
            label: updates.label !== undefined ? updates.label : label,
            // Only save type if it was explicitly changed by user, to prevent corrupting FK detection
            ...(updates.type !== undefined || typeExplicitlyChanged ? { type: updates.type !== undefined ? updates.type : type } : {}),
        };

        if (componentType === 'Form' && updates.required !== undefined) {
            newSettings.validation = {
                ...settings?.validation,
                required: updates.required
            };
        }

        onSave(newSettings);
    };

    const infoListTypes = [
        { value: 'text', label: 'Text' },
        { value: 'number', label: 'Number' },
        { value: 'date', label: 'Date' },
        { value: 'datetime', label: 'Date Time' },
        { value: 'boolean', label: 'Yes/No' },
        { value: 'badge', label: 'Badge(s)' },
        { value: 'image', label: 'Image' },
        { value: 'link', label: 'Link' },
    ];

    const formTypes = [
        { value: 'text', label: 'Text Input' },
        { value: 'textarea', label: 'Text Area' },
        { value: 'number', label: 'Number' },
        { value: 'email', label: 'Email' },
        { value: 'date', label: 'Date Picker' },
        { value: 'datetime', label: 'Date Time' },
        { value: 'checkbox', label: 'Checkbox' },
        { value: 'select', label: 'Select / Dropdown' },
        { value: 'image', label: 'Image' },
    ];

    const typeOptions = componentType === 'InfoList' ? infoListTypes : formTypes;

    if (componentType === 'Form') {
        const close = () => setOpen(false);
        const edit = () => {
            setLabel(settings?.label ?? fieldName);
            setType(settings?.type ?? (fkTable ? 'select' : 'text'));
            setTypeExplicitlyChanged(false);
            setRequired(settings?.validation?.required ?? defaultRequired);
            setFkDisplayColumn(settings?.fkDisplayColumn ?? '');
            setWidth(settings?.width ?? 'full');
            setOpen(true);
        };
        return <>
            <button type="button" className="min-w-0 flex-1 text-start" onClick={edit}>{children}</button>
            {open && <FormFieldDialog title="Field details" fieldKey={fieldName} label={label} changeLabel={setLabel}
                canSave={Boolean(label.trim())} close={close} save={()=>{
                    onSave({...settings,label,width,...(typeExplicitlyChanged && {type}),...(fkTable && {fkDisplayColumn}),
                        validation:{...settings?.validation,required}});
                    close();
                }}>
                <label>Field type<select className="block w-full" value={type} onChange={e=>{setType(e.target.value);setTypeExplicitlyChanged(true);}}>
                    {formTypes.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
                    {!formTypes.some(option=>option.value===type) && <option value={type}>{type}</option>}
                </select></label>
                {fkTable && <label>Display column<select className="block w-full" value={fkDisplayColumn} onChange={e=>setFkDisplayColumn(e.target.value)}>
                    <option value="">Default</option>{[...new Set(['id',...fkColumns,...(fkDisplayColumn?[fkDisplayColumn]:[])])].map(name=><option key={name}>{name}</option>)}
                </select></label>}
                <label>Width<select className="block w-full" value={width} onChange={e=>setWidth(e.target.value)}><option value="full">Full width</option><option value="half">Half width</option>{!['full','half'].includes(width) && <option value={width}>{width}</option>}</select></label>
                <fieldset><legend>Validation</legend><label><input type="checkbox" checked={required} onChange={e=>setRequired(e.target.checked)}/> Required</label></fieldset>
            </FormFieldDialog>}
        </>;
    }
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <div
                    className={cn(
                        "cursor-pointer hover:ring-2 hover:ring-primary/30 transition-all rounded-md",
                        open && "ring-2 ring-primary"
                    )}
                    title={`Click to configure ${fieldName}`}
                >
                    {children}
                </div>
            </PopoverTrigger>
            <PopoverContent className="w-80" align="start" side="right" sideOffset={8}>
                <div className="space-y-4">
                    <div className="space-y-1">
                        <h4 className="font-medium leading-none">Field Settings</h4>
                        <p className="text-xs text-muted-foreground">
                            {`Configure how ${fieldName} is displayed.`}
                        </p>
                    </div>

                    <div className="grid gap-3">
                            <div className="grid grid-cols-3 items-center gap-4">
                                <Label className="text-xs">Label</Label>
                                <Input
                                    value={label}
                                    onChange={(e) => {
                                        setLabel(e.target.value);
                                        handleSave({ label: e.target.value });
                                    }}
                                    placeholder={fieldName}
                                    className="col-span-2 h-8"
                                />
                            </div>
                            <div className="grid grid-cols-3 items-center gap-4">
                                <Label className="text-xs">Display</Label>
                                <Select
                                    value={type}
                                    onValueChange={(value) => {
                                        setType(value);
                                        handleSave({ type: value });
                                    }}
                                >
                                    <SelectTrigger className="col-span-2 h-8">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {typeOptions.map(opt => (
                                            <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>

                </div>
            </PopoverContent>
        </Popover>
    );
};
