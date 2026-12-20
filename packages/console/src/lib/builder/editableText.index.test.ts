import {afterEach, expect, it, vi} from 'vitest';
import {stampEditableText, clearEditableText} from './editableText';
import type {ComponentData} from '@/types/builder';

afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
});

it('indexes the current instances once, including alternate children, without retaining stale elements', () => {
    const nodes = [
        {id:'outer',type:'Container',props:{},children:[
            {id:'label',type:'Text',props:{text:'Title'}},
            {id:'bound',type:'Text',props:{text:'{{ record.title }}'}},
        ],versions:[{id:'alternate',name:'Alternate',overrides:{children:[
            {id:'alternateLabel',type:'Text',props:{text:'Alternate'}}
        ]}}]},
        {id:'plain',type:'Heading',props:{text:'Heading'}}
    ] as ComponentData[];
    document.body.innerHTML = '<div id="outer"><span data-fb-id="label"></span><span data-fb-id="label"></span>' +
        '<div data-fb-id="bound"></div><div data-fb-id="alternateLabel"></div></div><h2 id="plain"></h2>';
    const query = vi.spyOn(document, 'querySelectorAll');
    const scans = () => query.mock.calls.filter(([s]) => s === '[data-fb-id]').length;
    stampEditableText(document,nodes,false);
    expect(scans()).toBe(1);
    expect(document.querySelectorAll('[data-fb-edit-id="label"]')).toHaveLength(2);
    expect(document.querySelector('[data-fb-id="bound"]')).not.toHaveAttribute('data-fb-edit-id');
    expect(document.querySelector('[data-fb-id="alternateLabel"]')).toHaveAttribute('data-fb-edit-id','alternateLabel');
    expect(document.getElementById('plain')).toHaveAttribute('data-fb-edit-id','plain');
    clearEditableText(document);
    const old = document.querySelector('[data-fb-id="label"]')!;
    const fresh = old.cloneNode() as HTMLElement;
    old.replaceWith(fresh);
    stampEditableText(document,nodes,true);
    expect(scans()).toBe(1);
    expect(document.querySelector('[data-fb-edit-id]')).toBeNull();
    stampEditableText(document,nodes,false);
    expect(scans()).toBe(2);
    expect(old).not.toHaveAttribute('data-fb-edit-id');
    expect(fresh).toHaveAttribute('data-fb-edit-id','label');
});
