import {BASE_PATH} from '@/lib/edition';

export type ReportingStatus = {
  googleManaged?: boolean;
  googleSignInOrigin?: string;
  cloudflareRenewal?: boolean;
  property?: string;
  site?: string;
  host?: string;
  worker?: string;
  connection?: string;
  label?: string;
  reconnect?: boolean;
};

// Only reporting capabilities belong here. Sheets and deployment grants have separate flows.
export const reportingProviders = {
  google: {name: 'Google', capability: 'Analytics & Search Console'},
  cloudflare: {name: 'Cloudflare', capability: 'Analytics'},
};

export const reportingSources = [
  {
    id: 'analytics', provider: 'google', label: 'Google Analytics (GA4)',
    resource: (s: ReportingStatus) => s.property,
    reports: [['analytics', 'Acquisition & engagement'], ['returning', 'New and returning'],
      ['journey', 'Acquisition by device'], ['realtime', 'Real-time'], ['ads', 'Linked Ads']],
  },
  {
    id: 'search', provider: 'google', label: 'Search Console',
    resource: (s: ReportingStatus) => s.site,
    reports: [['search', 'Search Console'], ['inspection', 'URL inspection']],
  },
  {
    id: 'cloudflare', provider: 'cloudflare', label: 'Cloudflare',
    resource: (s: ReportingStatus) => s.host && !s.reconnect ? [s.host, s.worker].filter(Boolean).join(' / ') : undefined,
    reports: [['cloudflare', 'Cloudflare']],
  },
] as const;

export type ReportingSource = typeof reportingSources[number];

export function reportingPath(source: ReportingSource) {
  return BASE_PATH + '/settings?tab=accounts&report=' + source.provider + '&source=' + source.id;
}
