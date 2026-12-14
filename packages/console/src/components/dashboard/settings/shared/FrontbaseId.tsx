import { useEffect, useState } from 'react';
import { client } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';

type Link = { installation: string; activated: string };
type Status = Partial<Link> & {
  account?: string; email?: string; links?: Link[]; code?: string; hidden?: boolean; plan?: 'free';
};
const endpoint = '/api/frontbase-id';
const dashboard = 'https://app.frontbase.dev/admin/settings?tab=frontbase-id';

export function FrontbaseId({ cloud }: { cloud: boolean }) {
  const [status, setStatus] = useState<Status>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function request(action?: string, fields = {}) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { data } = action
        ? await client.instance.post<Status>(endpoint, { action, ...fields }, { headers: { 'X-Frontbase-ID': '1' } })
        : await client.instance.get<Status>(endpoint);
      if (!data || typeof data !== 'object') throw Error();
      setStatus(data);
      setCode('');
      if (action === 'sync') setMessage(data.plan ? 'License verified.' : 'This link was revoked. The badge is visible again.');
      if (action === 'unlink' || action === 'forget') setMessage('Disconnected. Local access is unchanged.');
    } catch (e) {
      const detail = (e as { response?: { data?: { detail?: string } } }).response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'Could not reach Frontbase ID. Please try again.');
    } finally { setBusy(false); }
  }
  useEffect(() => { void request(); }, []);

  return <Card className="max-w-2xl">
    <CardHeader>
      <CardTitle>Frontbase ID</CardTitle>
      <CardDescription>{cloud ? 'Link your self-hosted installations to this account for free.'
        : 'Optional free license for this installation. Your local login stays the same.'}</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4 text-sm" aria-busy={busy}>
      {busy && !status && <p role="status">Checking account…</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!status && !busy && <Button variant="outline" onClick={() => request()}>Retry</Button>}
      {status && (cloud ? <>
        <p className="break-all">{status.email} · ID {status.account}</p>
        <p>Only enter the code in an installation you control. Each code works once for 10 minutes. Generating another replaces it.</p>
        <Button disabled={busy} onClick={() => request('issue')}>Generate activation code</Button>
        {status.code && <div className="flex flex-wrap gap-2">
          <Input className="min-w-0 flex-1 font-mono" aria-label="Activation code" readOnly value={status.code} onFocus={e => e.target.select()} />
          <Button variant="outline" onClick={async () => {
            try { await navigator.clipboard.writeText(status.code!); setMessage('Code copied.'); }
            catch { setError('Select and copy the code manually.'); }
          }}>Copy code</Button>
        </div>}
        <div className="flex items-center justify-between border-t pt-4">
          <h3 className="font-semibold">Linked installations</h3>
          <Button variant="ghost" disabled={busy} onClick={() => request()}>Refresh</Button>
        </div>
        {!status.links?.length && <p className="text-muted-foreground">No installations linked yet.</p>}
        {status.links?.map(link => <div key={link.installation} className="flex flex-wrap items-center justify-between gap-2">
          <div><code className="break-all">{link.installation}</code><p>Free · {new Date(link.activated).toLocaleDateString()}</p></div>
          <Button disabled={busy} variant="outline" onClick={() => {
            if (window.confirm('Revoke this link? The badge returns the next time this installation checks its license.'))
              void request('revoke', { installation: link.installation });
          }}>Revoke</Button>
        </div>)}
      </> : status.plan ? <>
        <p className="font-medium" role="status">Free license active</p>
        <p className="break-all text-muted-foreground">Frontbase ID {status.account} · Installation {status.installation}</p>
        <label className="flex items-center justify-between gap-4 border-y py-4">
          Hide the Frontbase badge on published pages
          <Switch disabled={busy} checked={!!status.hidden} onCheckedChange={hidden => request('branding', { hidden })} />
        </label>
        <p>Works offline. Checking the license applies any revocation from Frontbase ID.</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} variant="outline" onClick={() => request('sync')}>Check license</Button>
          <Button disabled={busy} variant="outline" onClick={() => {
            if (window.confirm('Disconnect Frontbase ID and restore the badge?')) void request('unlink');
          }}>Disconnect</Button>
          {error && <Button disabled={busy} variant="ghost" onClick={() => {
            if (window.confirm('Remove the local license? You will need to revoke the remaining link in Cloud.')) void request('forget');
          }}>Remove locally</Button>}
        </div>
      </> : <>
        <p>Link a free account to hide the Frontbase badge on published pages. Activation sends a random installation ID and a linking credential. It does not enable telemetry.</p>
        <div className="flex flex-wrap gap-4">
          <a className="text-primary underline" target="_blank" rel="noreferrer" href={dashboard}>Get an activation code ↗</a>
          <a className="text-primary underline" target="_blank" rel="noreferrer" href="https://app.frontbase.dev/admin/signup">Create a free account ↗</a>
        </div>
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); void request('activate', { code: code.trim() }); }}>
          <label className="block space-y-2"><span>Activation code</span>
            <Input type="password" autoComplete="off" value={code} onChange={e => setCode(e.target.value)} required />
          </label>
          <Button type="submit" disabled={busy || !code.trim()}>Link and activate</Button>
        </form>
      </>)}
    </CardContent>
  </Card>;
}
