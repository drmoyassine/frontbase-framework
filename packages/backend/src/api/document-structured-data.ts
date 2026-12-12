import type {TemplatePatch} from '@frontbase/edge-core/template-policy';

function isoDate(value: string | undefined) {
    if (!value || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)) return;
    const day = value.slice(0, 10);
    const midnight = new Date(day + 'T00:00:00Z');
    if (Number.isFinite(Date.parse(value)) && Number.isFinite(midnight.getTime()) && midnight.toISOString().startsWith(day)) return value;
}

/** The same selected record and localized public metadata feed HTML and the author's preview. */
export function documentStructuredData(settings: TemplatePatch, metadata: {
    title: string; description?: string; canonical: string; locale: string; image?: string;
}) {
    const type = settings.entityType;
    if (!type || type === 'none') return;
    const name = (settings.entityName ?? metadata.title).trim().slice(0, 1000);
    if (!name) return;
    const canonical = metadata.canonical;
    const description = (settings.entityDescription ?? metadata.description)?.trim().slice(0, 4000);
    const entityId = canonical + (type === 'WebPage' ? '#webpage' : '#entity');
    const entity: Record<string, unknown> = {'@type': type, '@id': entityId, url: canonical, name};
    if (description) entity.description = description;
    if (metadata.image) entity.image = metadata.image;
    if (['WebPage','Article','WebSite','Course'].includes(type)) entity.inLanguage = metadata.locale;
    if (type === 'Article') {
        entity.headline = name;
        if (settings.authorName?.trim()) entity.author = {'@type':'Person', name:settings.authorName.trim().slice(0, 500)};
        const published = isoDate(settings.publicationDate), modified = isoDate(settings.modificationDate);
        if (published) entity.datePublished = published;
        if (modified) entity.dateModified = modified;
    }
    const graph = type === 'WebPage' ? [entity] : [
        {'@type':'WebPage', '@id':canonical + '#webpage', url:canonical, name:metadata.title.slice(0, 1000),
            inLanguage:metadata.locale, mainEntity:{'@id':entityId}}, entity,
    ];
    return {'@context':'https://schema.org', '@graph':graph};
}
