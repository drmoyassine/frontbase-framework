import { useEffect, useState } from 'react';
import { getSetupStatus, loginProductAdmin, postSetup, type SetupStatus } from '@/lib/api';
import { authorizeInitialSetupClaim } from '@/lib/setup-claim';

const PRODUCT_DASHBOARD = '/frontbase-admin/dashboard';
const PRODUCT_LOGIN = '/frontbase-admin/login';

export function Setup({ status }: { status: SetupStatus }) {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [prepareAgent, setPrepareAgent] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const [claimAuthorized, setClaimAuthorized] = useState(false);
    const [checkingClaim, setCheckingClaim] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const { setupEnabled, setupExpired } = status;
    const openSetup = setupEnabled && status.setupTokenRequired === false;
    const canEnroll = setupEnabled && (openSetup || (!checkingClaim && claimAuthorized));

    useEffect(() => {
        if (openSetup) return;
        let active = true;
        const authorize = () => { void authorizeInitialSetupClaim(setupEnabled)
            .then((authorized) => {
                if (active) { setClaimAuthorized(authorized); if (authorized) setError(null); }
            })
            .catch((err) => {
                if (!active) return;
                setError(err instanceof Error ? err.message : 'The setup link is invalid or expired');
            })
            .finally(() => {
                if (active) setCheckingClaim(false);
            });
        };
        authorize();
        window.addEventListener('hashchange', authorize);
        return () => { active = false; window.removeEventListener('hashchange', authorize); };
    }, [openSetup, setupEnabled]);

    async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError(null);
        if (password !== confirmPassword) {
            setError('Passwords do not match');
            return;
        }
        setLoading(true);

        try {
            if (!canEnroll) throw new Error('Administrator setup is unavailable in this browser.');
            const current = await getSetupStatus();
            if (current.setupExpired) throw new Error('The setup authorization has expired. Your entries are preserved. Renew the secure setup link, then try again.');
            if (!current.setupEnabled) throw new Error('Administrator setup is no longer available. Your entries are preserved.');
            if (current.setupAuthorized === false) throw new Error('Your browser setup session has expired. Open the original private administrator setup link in another tab, then return here and click Create admin account. Your entries are preserved.');
            await postSetup(email, password);
            try {
                await loginProductAdmin(email, password);
                if (prepareAgent) {
                    try { sessionStorage.setItem('frontbase:prepare-qwen-after-setup','yes'); } catch { /* Manual download remains available. */ }
                }
                window.location.replace(prepareAgent ? '/frontbase-admin/settings?tab=frontagent' : PRODUCT_DASHBOARD);
            } catch {
                // Setup is now locked. Leave this artifact even if the automatic
                // login unexpectedly fails and let the product console retry.
                window.location.replace(PRODUCT_LOGIN);
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Setup failed';
            setError(['http_403', 'invalid_setup_token', 'setup_link_expired'].includes(message)
                ? 'Setup authorization was refused or expired. Your entries are preserved. Renew the secure setup link, then try again.'
                : message);
        } finally {
            setLoading(false);
        }
    }

    return (
        <main className="mx-auto max-w-lg px-6 py-12">
            <h1 className="text-3xl font-semibold">Initial setup</h1>
            <p className="mt-2 text-sm text-muted-foreground">
                Create the first admin account for this deployment.
            </p>

            {!openSetup && checkingClaim && (
                <p className="mt-8 rounded border px-4 py-3 text-sm text-muted-foreground">
                    Verifying your secure setup link…
                </p>
            )}

            {!checkingClaim && setupExpired && (
                <p className="mt-8 rounded border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                    This setup link has expired. Generate a new link from the deployment command and try again.
                </p>
            )}

            {!checkingClaim && !setupEnabled && !setupExpired && (
                <p className="mt-8 rounded border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                    Secure browser setup is not enabled for this deployment. Redeploy the same app with <code>--setup-link</code>, or seed an administrator from the deployment command.
                </p>
            )}

            {!openSetup && !checkingClaim && setupEnabled && claimAuthorized && (
                <p className="mt-8 rounded border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                    Secure setup link verified. Choose the first administrator credentials below.
                </p>
            )}

            {!openSetup && !checkingClaim && setupEnabled && !claimAuthorized && (
                <p className="mt-8 rounded border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                    Open the secure setup link provided when you deployed Frontbase. If it has expired, generate a new setup link for this installation.
                </p>
            )}

                {error && <p role="alert" className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

            {canEnroll && <form className="mt-8 space-y-6" onSubmit={handleSubmit}>
                <div>
                    <label htmlFor="setup-email" className="block text-sm font-medium text-muted-foreground">Email</label>
                    <input
                        className="mt-2 w-full rounded border px-3 py-2"
                        id="setup-email"
                        type="email"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        required
                    />
                </div>
                <div>
                    <label htmlFor="setup-password" className="block text-sm font-medium text-muted-foreground">Password</label>
                    <input
                        className="mt-2 w-full rounded border px-3 py-2"
                        id="setup-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={8}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        required
                    />
                </div>
                <div>
                    <label htmlFor="setup-confirm-password" className="block text-sm font-medium text-muted-foreground">Confirm password</label>
                    <input
                        className="mt-2 w-full rounded border px-3 py-2"
                        id="setup-confirm-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={8}
                        value={confirmPassword}
                        onChange={(event) => setConfirmPassword(event.target.value)}
                        required
                    />
                </div>
                <button
                    type="button"
                    aria-controls="setup-password setup-confirm-password"
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword(value => !value)}
                    className="rounded border px-3 py-2 text-sm"
                >
                    {showPassword ? 'Hide passwords' : 'Show passwords'}
                </button>
                <p className="text-sm text-muted-foreground">
                    Check your email before continuing. Save these credentials in your password manager.
                    Password-reset email requires mail delivery to be configured for this installation.
                </p>

                <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" checked={prepareAgent} onChange={e=>setPrepareAgent(e.target.checked)} />
                    Set up Workspace Agent and download Qwen to this browser (508 MiB)
                </label>
                <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex items-center justify-center rounded bg-slate-950 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                    {loading ? 'Setting up…' : 'Create admin account'}
                </button>
            </form>}
        </main>
    );
}
