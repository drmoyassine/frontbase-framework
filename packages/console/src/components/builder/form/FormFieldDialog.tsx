import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { VariableInput } from '@/components/builder/VariableInput';

interface Props {
    title: string;
    fieldKey: string;
    changeKey?: (key: string) => void;
    label: string;
    changeLabel: (label: string) => void;
    children: ReactNode;
    close: () => void;
    save: () => void;
    canSave: boolean;
    remove?: () => void;
    canRemove?: boolean;
}

export function FormFieldDialog(props: Props) {
    return <Dialog open onOpenChange={open => { if (!open) props.close(); }}>
        <DialogContent aria-describedby={undefined} className="max-h-[85vh] overflow-y-auto">
            <DialogHeader><DialogTitle>{props.title}</DialogTitle></DialogHeader>
            <label>Field key<Input value={props.fieldKey} disabled={!props.changeKey} maxLength={48}
                onChange={event => props.changeKey?.(event.target.value)} /></label>
            <label>Label<VariableInput ariaLabel="Label" value={props.label} onChange={props.changeLabel} /></label>
            {props.children}
            <div className="flex flex-wrap gap-2">
                {props.remove && <Button variant="outline" disabled={!props.canRemove} onClick={props.remove}>Remove field</Button>}
                <Button variant="outline" onClick={props.close}>Cancel</Button>
                <Button disabled={!props.canSave} onClick={props.save}>Save field</Button>
            </div>
        </DialogContent>
    </Dialog>;
}

export function FormFieldsHeading({enabled,total,change}:{enabled:number;total:number;change:(enabled:boolean)=>void}) {
    return <div className="flex items-center justify-between">
        <h3 className="font-medium">Fields · {enabled}/{total}</h3>
        <label><input type="checkbox" checked={total>0 && enabled===total} disabled={!total}
            ref={input=>{if(input)input.indeterminate=enabled>0 && enabled<total;}}
            onChange={event=>change(event.target.checked)}/> Enable all</label>
    </div>;
}
