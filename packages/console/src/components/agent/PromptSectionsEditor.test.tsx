import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { PromptSectionsEditor } from './PromptSectionsEditor';
import { assemblePrompt } from './promptSections';

function Example() {
    const [sections, change] = useState([{ id: 1, title: 'Opening', text: 'Be brief.' }]);
    const { systemPrompt, error } = assemblePrompt(sections);
    return <PromptSectionsEditor sections={sections} onChange={change} prompt={systemPrompt} error={error}
        capabilities={<details><summary>Tools</summary>Available tools</details>} />;
}

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const change = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });

afterEach(cleanup);

it('keeps tool-use guidance editable in Guardrails and never offers a separate greeting block', async () => {
    render(<Example />);
    click('Edit source');
    click('Add block');
    for (const name of ['Persona', 'Objectives', 'Guardrails', 'Business Knowledge', 'Example', 'Custom Instructions']) {
        expect(button(name)).toBeVisible();
    }
    expect(screen.queryByRole('button', { name: /greeting/i })).toBeNull();
    click('Guardrails');
    expect(screen.getByLabelText('Section title')).toHaveValue('Guardrails');
    const body = screen.getByLabelText('System prompt source') as HTMLTextAreaElement;
    expect(body.value).toMatch(/greeting/i);
    expect(body.value).toMatch(/tool/i);
    change('Section title', 'Limits');
    change('System prompt source', 'Ask before changing anything.');
    click('Limits');
    expect(screen.queryByLabelText('Section title')).toBeNull();
    expect(button('Limits')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Tools')).toBeVisible();
    click('Preview prompt');
    expect(await screen.findByLabelText('Assembled system prompt')).toHaveValue('Be brief.\n\nAsk before changing anything.');
});

it('duplicates static blocks with independent instructions and keeps capabilities outside the ordered text', async () => {
    render(<Example />);
    click('Edit source');
    click('Add block');
    click('Business Knowledge');
    change('Section title', 'Support');
    change('System prompt source', 'Use the help centre.');
    click('Duplicate section');
    expect(screen.getByLabelText('Section title')).toHaveValue('Support copy');
    expect(screen.getByLabelText('System prompt source')).toHaveValue('Use the help centre.');
    change('System prompt source', 'Use the guide.');
    click('Move section up');
    const order = within(screen.getByRole('list', { name: 'Section order' }));
    expect(order.getAllByRole('listitem')).toHaveLength(3);
    expect(order.queryByText('Tools')).toBeNull();
    click('Preview prompt');
    expect(await screen.findByLabelText('Assembled system prompt')).toHaveValue('Be brief.\n\nUse the guide.\n\nUse the help centre.');
});

it('renders section titles and formatted instructions without interpreting markup', async () => {
    render(<Example />);
    expect(screen.queryByRole('button',{name:'Split at cursor'})).toBeNull();
    click('Edit source');
    change('System prompt source', '### Examples\n- First\n- ==Important==\n1. Next\n2. Last\n<img src=x onerror=alert(1)>');
    click('Add block');
    click('Custom Instructions');
    change('Section title','Look here');
    change('System prompt source','Ask first.');
    click('Move section up');
    click('Preview prompt');
    const preview = await screen.findByRole('region',{name:'Prompt preview'});
    expect(within(preview).getAllByRole('heading',{level:2}).map(h=>h.textContent)).toEqual(['Look here','Opening']);
    expect(within(preview).getByRole('heading',{level:3})).toHaveTextContent('Examples');
    expect(preview.querySelector('ul mark')).toHaveTextContent('Important');
    expect(preview.querySelectorAll('ol li')).toHaveLength(2);
    expect(preview.querySelector('img')).toBeNull();
    expect(preview.querySelector('p')).toHaveTextContent('Ask first.');
    expect(screen.getByLabelText('Assembled system prompt')).toHaveValue('Ask first.\n\n### Examples\n- First\n- ==Important==\n1. Next\n2. Last\n<img src=x onerror=alert(1)>');
});

it('keeps visual format changes across editor and source switches', async ({ onTestFinished }) => {
    // ProseMirror scrolls the selection after each command. jsdom has no layout engine.
    if (!Range.prototype.getClientRects) {
        Object.defineProperties(Range.prototype, {
            getClientRects: { configurable: true, value: () => [] },
            getBoundingClientRect: { configurable: true, value: () => new DOMRect() },
        });
        onTestFinished(() => {
            Reflect.deleteProperty(Range.prototype, 'getClientRects');
            Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
        });
    }
    render(<Example />);
    const editor = await screen.findByLabelText('System prompt');
    change('Text style','h3');
    expect(editor.querySelector('h3')).toHaveTextContent('Be brief.');
    fireEvent.keyDown(editor, {key:'a', code:'KeyA', ctrlKey:true, keyCode:65});
    click('Bulleted list');
    expect(editor.querySelector('ul li')).toHaveTextContent('Be brief.');
    click('Numbered list');
    expect(editor.querySelector('ol li')).toHaveTextContent('Be brief.');
    click('Edit source');
    expect(screen.getByLabelText('System prompt source')).toHaveValue('1. Be brief.');
    click('Visual editor');
    await screen.findByLabelText('System prompt');
    change('Text style','paragraph');
    expect(screen.getByLabelText('System prompt').querySelector('p')).toHaveTextContent('Be brief.');
});
