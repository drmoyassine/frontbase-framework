import { useEffect, useState } from 'react';
import { readPublicationState } from './directory/layoutPublicationClient';

export function useSeoLocales() {
    const [locales, setLocales] = useState<string[]>([]);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        async function loadLocales() {
            try {
                const publication = await readPublicationState(signal);
                return publication.availableLocales;
            } catch {
                // Older installations may only expose translation-generation settings.
                if (signal.aborted) return [];
                const response = await fetch('/api/project/translation-generation/', {
                    credentials: 'include',
                    signal,
                });
                if (!response.ok) return [];
                const { configuration } = await response.json();
                return [configuration?.sourceLocale, ...(configuration?.targetLocales ?? [])].filter(Boolean);
            }
        }
        void loadLocales().then(codes => {
            if (!signal.aborted) setLocales(codes);
        }).catch(() => {});
        return () => controller.abort();
    }, []);

    return locales;
}
