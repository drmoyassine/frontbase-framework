import { resolveEngineOrigin } from './edgeUtils';

export interface PageTarget {
  id: string;
  name: string;
  url: string;
  project_target?: boolean;
  environment?: string;
  is_shared?: boolean;
  is_system?: boolean;
  edge_db_id?: string | null;
}

/** The Cloud service publishes locally, under the signed-in workspace. A
 *  customer gets its public origin, never the control-plane engine URL. */
export function pageTargets(rows: PageTarget[], cloud: boolean, slug?: string): PageTarget[] {
  const available = rows.filter(row => !!row.edge_db_id);
  if (!cloud) return available;
  const assigned=available.filter(row=>row.project_target===true);
  if(assigned.length) return assigned.map(row=>({...row,name:row.name+' · '+row.environment}));
  const targets = available.filter(row => !row.is_system && row.id !== 'local' && row.id !== 'local-edge');
  if (!slug || !/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(slug)
      || !available.some(row => row.is_system && row.id === 'local-edge')) return targets;
  const { hostname, origin } = window.location;
  if (!hostname.startsWith('app.')) return targets;
  const url = hostname === 'app.frontbase.dev'
    ? resolveEngineOrigin(null, true, slug)
    : origin.replace('://app.', '://' + slug + '.');
  return [{ id: 'local', name: 'Frontbase Cloud', url }, ...targets];
}

export async function loadPageTargets(cloud: boolean, slug?: string) {
  const response = await fetch('/api/edge-engines/active/by-scope/full', { cache: 'no-store' });
  if (!response.ok) throw new Error('Cannot load publish targets');
  return pageTargets(await response.json(), cloud, slug);
}
