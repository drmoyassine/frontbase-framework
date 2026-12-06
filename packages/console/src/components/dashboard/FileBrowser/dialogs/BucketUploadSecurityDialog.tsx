import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useEdgeProviders } from '@/hooks/useEdgeInfrastructure';
import { bucketUploadSecurity, bucketUploadSecurityKey, connectedAccountsHref, uploadSecurityLabel } from '@/lib/bucket-upload-security';

export function BucketUploadSecurityDialog({ providerId, bucketId, name, onClose }:
    { providerId: string; bucketId: string; name: string; onClose(): void }) {
    const id = useId();
    const client = useQueryClient();
    const queryKey = bucketUploadSecurityKey(providerId, bucketId);
    const { data, isError } = useQuery({ queryKey, queryFn: ({ signal }) => bucketUploadSecurity(providerId, bucketId, { signal }) });
    const { data: accounts, isError: accountsError } = useEdgeProviders();
    const scanners = accounts?.filter(account => account.provider === 'malware_scanner' && account.is_active) ?? [];
    const [selection, setSelection] = useState<string>();
    const selected = selection ?? data?.accountId ?? '';
    const save = useMutation({
        mutationFn: (scannerAccountId: string) => bucketUploadSecurity(providerId, bucketId, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scannerAccountId }),
        }),
        onSuccess: status => {
            client.setQueryData(queryKey, status);
            void client.invalidateQueries({ queryKey: ['edge-providers'] });
            setSelection(undefined);
        },
    });
    const importAvailable = data?.source === 'deployment' && data.canImport;
    const canSave = Boolean(data && selected && selected !== data.accountId &&
        (scanners.some(account => account.id === selected) || (selected === 'deployment' && importAvailable)));
    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (canSave && !save.isPending) save.mutate(selected);
    };

    return <Dialog open onOpenChange={open => { if (!open && !save.isPending) onClose(); }}>
        <DialogContent>
            <DialogHeader>
                <DialogTitle>Upload security</DialogTitle>
                <DialogDescription>Choose the malware scanner for public form uploads to {name}.</DialogDescription>
            </DialogHeader>
            <form className="space-y-4" onSubmit={submit}>
                <p role="status" className="text-sm">{data ? uploadSecurityLabel(data) : isError ? '' : 'Loading upload security…'}</p>
                <div className="space-y-2">
                    <label htmlFor={id} className="block text-sm font-medium">Malware scanner</label>
                    <select id={id} className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                        value={selected} disabled={!data || save.isPending} onChange={event => { setSelection(event.target.value); save.reset(); }}>
                        <option value="">Choose a scanner</option>
                        {importAvailable && <option value="deployment">Use deployment scanner</option>}
                        {data?.accountId && !scanners.some(account => account.id === data.accountId) &&
                            <option value={data.accountId} disabled>{data.accountName ?? 'Selected scanner unavailable'}</option>}
                        {scanners.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
                    </select>
                    <a className="text-sm underline" href={connectedAccountsHref} target="_blank" rel="noopener noreferrer">Manage scanners in Connected Accounts</a>
                </div>
                {(isError || accountsError || save.isError) && <p role="alert" className="text-sm text-destructive">
                    {save.error?.message ?? (isError ? 'Could not load upload security.' : 'Could not load connected scanner accounts.')}
                </p>}
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Done</Button>
                    <Button type="submit" disabled={!canSave || save.isPending}>{save.isPending ? 'Testing scanner…' : 'Save upload security'}</Button>
                </DialogFooter>
            </form>
        </DialogContent>
    </Dialog>;
}
