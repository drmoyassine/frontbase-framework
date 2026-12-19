import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { builtins } from '@frontbase/builder/descriptor/builtins';
import {
    fetchRegistryDescriptor, getCachedRegistryDescriptor, getDescriptorComponent,
    mapComponentPropsToFields, reshapeRegistryDescriptor, useRegistryDescriptor,
} from './registryDescriptor';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const custom = { type: 'Widget', props: [{ name: 'title', type: 'text' }] };
const valid = [custom, { type: 'Heading', props: [] }];

it('accepts flat, wrapped and keyed exports and replaces a type as a unit', () => {
    const flat = reshapeRegistryDescriptor(valid)!;
    expect(reshapeRegistryDescriptor({ components: valid })).toEqual(flat);
    expect(reshapeRegistryDescriptor(flat)).toEqual(flat);
    expect(mapComponentPropsToFields(flat.components.Widget!)[0]).toMatchObject({ name: 'title', label: 'title' });
});

it('rejects broken envelopes, unsafe keys and malformed metadata before mapping', () => {
    for (const input of [
        null, [], [{}], { components: [] }, { components: 'bad' }, { components: { Text: {} } },
        [custom, custom], [custom, { type: 'Bad', props: 'no' }], [{ type: '__proto__', props: [] }],
        [{ type: 'Bad', props: [...custom.props, ...custom.props] }],
        ...[{ name: 'constructor' }, { label: {} }, { hidden: 1 }, { styleTarget: 'invalid' },
            { type: 'select', options: [null] }, { type: 'select', options: [{ value: '', label: 'empty' }] },
            { type: 'select', options: [{ value: 123 }] }, { default: {} }, { type: 'unsupported' }]
            .map(overrides => [{ type: 'Widget', props: [{ ...custom.props[0], ...overrides }] }]),
    ]) expect(reshapeRegistryDescriptor(input)).toBeNull();
    expect(getDescriptorComponent('toString')).toBeUndefined();
});

it('keeps every stock type available on a cold 503 and retries in place on reconnect', async () => {
    const request = vi.fn().mockResolvedValueOnce(new Response('', { status: 503 }))
        .mockResolvedValueOnce(Response.json(valid));
    vi.stubGlobal('fetch', request);
    const project = {};
    const hook = renderHook(() => useRegistryDescriptor(project));
    expect(hook.result.current).toBe(builtins);
    await act(async () => { expect(await fetchRegistryDescriptor(project)).toBeNull(); });
    expect(request).toHaveBeenCalledTimes(1);
    expect(getCachedRegistryDescriptor(project)).toBeNull();
    for (const type of ['Row','Column','Section','Stack','Divider','Breadcrumb','Tabs','Accordion',
        'Hero','Features','CTA','FAQ','AuthForm','Separator']) {
        expect(getDescriptorComponent(type, project)).toBe(builtins.components[type]);
        expect(builtins.components[type]).toBeDefined();
    }
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(hook.result.current.components.Widget).toBeDefined());
    expect(hook.result.current.components.Heading!.editable.props).toEqual([]);
    expect(hook.result.current.components.Text).toBe(builtins.components.Text);
    expect(await fetchRegistryDescriptor(project)).toBe(hook.result.current);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0][1]).toMatchObject({ credentials: 'include' });
});

it('does not share project metadata or keep a failed response in memory', async () => {
    const request = vi.fn().mockResolvedValueOnce(Response.json({ components: { Text: {} } }))
        .mockResolvedValueOnce(Response.json(valid)).mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', request);
    const first = {}, second = {};
    expect(await fetchRegistryDescriptor(first)).toBeNull();
    const [a,b] = await Promise.all([fetchRegistryDescriptor(first), fetchRegistryDescriptor(first)]);
    expect(a).toBe(b);
    expect(a?.components.Widget).toBeDefined();
    const { result, rerender } = renderHook(project => useRegistryDescriptor(project), { initialProps: first });
    expect(result.current.components.Widget).toBeDefined();
    rerender(second);
    expect(result.current).toBe(builtins);
    expect(await fetchRegistryDescriptor(second)).toBeNull();
    expect(getDescriptorComponent('Widget', second)).toBeUndefined();
    expect(request).toHaveBeenCalledTimes(3);
});
