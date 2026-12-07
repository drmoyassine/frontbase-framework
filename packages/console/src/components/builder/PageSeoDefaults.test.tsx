import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Page } from '@/types/builder';
import { PageSeoDefaults } from './PageSeoDefaults';

vi.mock('./TemplatePolicyFields', () => ({
    TemplatePolicyFields: ({ value, onChange }: {
        value: { title?: string };
        onChange: (value: { title: string }) => void;
    }) => <input aria-label="SEO title" value={value.title ?? ''} onChange={e => onChange({title: e.target.value})}/>,
}));

afterEach(() => vi.unstubAllGlobals());

it('lets ordinary pages author Arabic SEO from the published locale list without AI translation setup', async () => {
    const page = {id: 'home', layoutData: {content: [], root: {}}} as Page;
    const save = vi.fn();
    const fetch = vi.fn(async () => Response.json({
        pointer: null,
        pageIds: [],
        locales: ['en', 'ar'],
        availableLocales: ['en', 'ar'],
    }));
    vi.stubGlobal('fetch', fetch);
    render(<PageSeoDefaults page={page} onChange={save}/>);

    await screen.findByRole('option', {name: 'ar'});
    fireEvent.change(screen.getByRole('combobox', {name: 'Language'}), {target: {value: 'ar'}});
    fireEvent.change(screen.getByRole('textbox', {name: 'SEO title'}), {target: {value: 'الدراسة في الولايات المتحدة'}});

    expect(fetch).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
        root: {templatePolicy: expect.objectContaining({
            defaults: {values: {}, locales: {ar: {title: 'الدراسة في الولايات المتحدة'}}},
        })},
    }));
});
