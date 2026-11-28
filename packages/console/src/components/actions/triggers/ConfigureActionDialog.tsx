import type { ReactNode } from 'react';
import {Dialog,DialogContent,DialogHeader,DialogTitle} from '@/components/ui/dialog';

export function ConfigureActionDialog({open,close,children}:{open:boolean;close():void;children:ReactNode}) {
    return <Dialog open={open} onOpenChange={next=>{if(!next)close();}}>
        <DialogContent aria-describedby={undefined} className="max-w-md max-h-[85vh] overflow-y-auto">
            <DialogHeader><DialogTitle>Configure Action</DialogTitle></DialogHeader>
            {children}
        </DialogContent>
    </Dialog>;
}
