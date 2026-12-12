/** VITE_DEPLOYMENT_MODE selects the self-host or cloud console. */
export type DeploymentMode = 'self-host' | 'cloud';

export const DEPLOYMENT_MODE: DeploymentMode =
  (import.meta.env.VITE_DEPLOYMENT_MODE as DeploymentMode) || 'self-host';

export const isCloud = (): boolean => DEPLOYMENT_MODE === 'cloud';
export const isSelfHost = (): boolean => DEPLOYMENT_MODE !== 'cloud';

/** BrowserRouter basename — differs between editions. */
export const BASE_PATH: string = isCloud() ? '/admin' : '/frontbase-admin';

/** Same-origin requests use the development proxy or deployed host. */
export function getApiBase(): string {
  return ''; // relative → Vite proxy (dev) / nginx (prod)
}

/** The workspace chat endpoint is shared by both deployment modes. */
export function getAgentChatUrl(profileSlug: string): string {
  return `/api/agent/chat/${profileSlug}`;
}
