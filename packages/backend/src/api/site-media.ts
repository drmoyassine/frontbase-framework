import {siteMediaSchema,type SiteMedia} from '@frontbase/edge-core/directory/configuration';
import {publicImage} from './live-document-seo.js';

// Public media only. A self-hosted entry can install a fallback before serving requests.
// Never use a project PUT body or a tenant's settings as deployment configuration.
export function siteMedia(owner:string):SiteMedia {
    if (owner!=='_root') return {};
    const input=(globalThis as typeof globalThis & {FRONTBASE_SITE_MEDIA?:unknown}).FRONTBASE_SITE_MEDIA;
    return input ? siteMediaSchema.safeParse(input).data ?? {} : {};
}
export function projectBrand(owner:string,project:Record<string,unknown>,url:string) {
    const defaults=siteMedia(owner);
    const logoUrl=publicImage(project.logoUrl,url)??defaults.logoUrl;
    const faviconUrl=publicImage(project.faviconUrl,url)??defaults.faviconUrl;
    return {logoUrl,faviconUrl};
}
