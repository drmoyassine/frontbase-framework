import { useEffect, useState } from 'react';
import { readTemplatePolicy, type TemplatePolicy } from '@frontbase/edge-core/template-policy';
import type { Page } from '@/types/builder';
import { TemplatePolicyFields } from './TemplatePolicyFields';

export function PageSeoDefaults({page, onChange}: {
    page: Page;
    onChange: (layout: NonNullable<Page['layoutData']>) => void;
}) {
    const [locale, setLocale] = useState('');
    const [locales, setLocales] = useState<string[]>([]);
    useEffect(() => {
        let active = true;
        fetch('/api/project/translation-generation/', {credentials:'include'})
            .then(response => response.ok ? response.json() : null)
            .then(value => {
                if (active) setLocales([value?.configuration?.sourceLocale, ...value?.configuration?.targetLocales ?? []].filter(Boolean));
            })
            .catch(() => {});
        return () => { active = false; };
    }, []);
    let policy: TemplatePolicy;
    try {
        policy = readTemplatePolicy(page.layoutData?.root);
    } catch {
        return <p role="alert">SEO settings could not be read. Reload before editing.</p>;
    }
    const defaults = policy.defaults;
    const patch = locale ? defaults.locales?.[locale] ?? {} : defaults.values;
    const update = (values: typeof patch) => onChange({
        content:page.layoutData?.content ?? [],
        root:{...page.layoutData?.root, templatePolicy:{
            ...policy,
            defaults:locale ? {...defaults, locales:{...defaults.locales, [locale]:values}} : {...defaults, values},
        }},
    });
    return <div className="space-y-4">
        <label className="block text-sm">Language
            <select className="mt-1 w-full rounded border bg-background p-2" value={locale} onChange={event => setLocale(event.target.value)}>
                <option value="">All languages</option>
                {[...new Set([...locales, ...Object.keys(defaults.locales ?? {})])].map(code =>
                    <option key={code} value={code}>{code}</option>)}
            </select>
        </label>
        <TemplatePolicyFields section="seo" value={patch} onChange={update} recordContext={false}/>
    </div>;
}
