import {
    WORKSPACE_DEFAULT_PROMPT, WORKSPACE_PROMPT_STARTERS, PROMPT_SECTION_BREAK, PROMPT_SECTION_TITLE_MAX, readPromptSections, WORKSPACE_PROMPT_MAX,
    type FrontbaseWorkspaceDraft,
} from '@frontbase/agent/control-plane';

export type PromptSection = { id: number; title: string; text: string };

// Only seed new/default profiles. Preserve any published single-block prompt verbatim.
export function defaultWorkspaceDraft(systemPrompt: string): FrontbaseWorkspaceDraft {
    return {
        name: 'Workspace Agent', systemPrompt, tools: ['local_date'], skills: [],
        ...(systemPrompt === WORKSPACE_DEFAULT_PROMPT && {
            promptSections: WORKSPACE_PROMPT_STARTERS.map(({ title, text }) => ({ title, length: text.length })),
        }),
    };
}

export function editProfile({ systemPrompt, promptSections, ...settings }: FrontbaseWorkspaceDraft) {
    const bodies = readPromptSections(systemPrompt, promptSections) ?? [{ title: 'Instructions', text: systemPrompt }];
    return { ...settings, sections: bodies.map((body, index) => ({ ...body, id: index + 1 })) };
}

// Trim only the outer edges as the API does. Internal indentation and blank lines
// in examples or Markdown are part of the author's instructions.
export function assemblePrompt(sections: PromptSection[]) {
    const texts = sections.map(({ text }, index) => {
        if (index === 0) text = text.trimStart();
        if (index === sections.length - 1) text = text.trimEnd();
        return text;
    });
    const systemPrompt = texts.join(PROMPT_SECTION_BREAK);
    const promptSections = sections.map(({ title }, i) => ({ title: title.trim(), length: texts[i].length }));
    const invalid = sections.findIndex(({ title, text }) => !title.trim() || title.length > PROMPT_SECTION_TITLE_MAX || !text.trim());
    let error = '';
    if (invalid >= 0) error = 'Section ' + (invalid + 1) + ' needs a title and instructions before saving.';
    else if (systemPrompt.length > WORKSPACE_PROMPT_MAX) error = 'Shorten the prompt by ' + (systemPrompt.length - WORKSPACE_PROMPT_MAX) + ' characters.';
    return { systemPrompt, promptSections, error };
}

export function runtimeProfile(draft: FrontbaseWorkspaceDraft | null) {
    if (!draft) return null;
    const { promptSections: _layout, ...profile } = draft;
    return profile;
}
