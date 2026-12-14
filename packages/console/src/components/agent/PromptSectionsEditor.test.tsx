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

it('keeps tool-use guidance editable in Guardrails and never offers a separate greeting block', () => {
    render(<Example />);
    click('Add block');
    for (const name of ['Persona', 'Objectives', 'Guardrails', 'Business Knowledge', 'Example', 'Custom Instructions']) {
        expect(button(name)).toBeVisible();
    }
    expect(screen.queryByRole('button', { name: /greeting/i })).toBeNull();
    click('Guardrails');
    expect(screen.getByLabelText('Section title')).toHaveValue('Guardrails');
    const body = screen.getByLabelText('System prompt') as HTMLTextAreaElement;
    expect(body.value).toMatch(/greeting/i);
    expect(body.value).toMatch(/tool/i);
    change('Section title', 'Limits');
    change('System prompt', 'Ask before changing anything.');
    click('Limits');
    expect(screen.queryByLabelText('Section title')).toBeNull();
    expect(button('Limits')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Tools')).toBeVisible();
    click('Preview prompt');
    expect(screen.getByLabelText('Assembled system prompt')).toHaveValue('Be brief.\n\nAsk before changing anything.');
});

it('duplicates static blocks with independent instructions and keeps capabilities outside the ordered text', () => {
    render(<Example />);
    click('Add block');
    click('Business Knowledge');
    change('Section title', 'Support');
    change('System prompt', 'Use the help centre.');
    click('Duplicate section');
    expect(screen.getByLabelText('Section title')).toHaveValue('Support copy');
    expect(screen.getByLabelText('System prompt')).toHaveValue('Use the help centre.');
    change('System prompt', 'Use the guide.');
    click('Move section up');
    const order = within(screen.getByRole('list', { name: 'Section order' }));
    expect(order.getAllByRole('listitem')).toHaveLength(3);
    expect(order.queryByText('Tools')).toBeNull();
    click('Preview prompt');
    expect(screen.getByLabelText('Assembled system prompt')).toHaveValue('Be brief.\n\nUse the guide.\n\nUse the help centre.');
});
