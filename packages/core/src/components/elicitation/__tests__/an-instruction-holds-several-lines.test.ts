// @vitest-environment jsdom
/**
 * What a person writes instead of an approval may take several lines, and Enter still sends it, as
 * it does in the editor whose place the panel took: `submit-on-enter="false"` turns the two round.
 */
import { afterEach, describe, expect, it } from 'vitest';
import '../../../index.js';
import { aparteGlobalConfig } from '../../../config/index.js';
import { requestUserInput } from '../../../elicitation/index.js';
import { aparteKit } from '../../../../../../packages/plugins/kit/src/kit.js';
import type { AparteKit } from '../../../roles/index.js';
import { byName, write } from '../../../__tests__/role-hooks.js';

let end: AbortController | null = null;
afterEach(() => {
    end?.abort();
    document.body.innerHTML = '';
    aparteGlobalConfig.setKit(aparteKit);
});

/** An approval in a composer, its field, and how the request stands. */
function approval(submitOnEnter = true) {
    document.body.innerHTML = `<aparte-chat${submitOnEnter ? '' : ' submit-on-enter="false"'}></aparte-chat>`;
    end = new AbortController();
    const state: { answer?: unknown } = {};
    requestUserInput({ kind: 'approval', message: 'Allow delete_file?', options: [{ value: 'yes', label: 'Go on' }], signal: end.signal })
        .then((answer) => { state.answer = answer; }, () => { /* taken away */ });
    const panel = document.querySelector<HTMLElement>('.aparte-elic-panel')!;
    const field = byName<HTMLTextAreaElement>(panel, 'textbox', /instead/);
    /** Whether the key was taken, and what the request came to. */
    const enter = async (more: KeyboardEventInit = {}): Promise<{ taken: boolean; answer: unknown }> => {
        const key = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...more });
        field.dispatchEvent(key);
        await new Promise((r) => { setTimeout(r, 0); });
        return { taken: key.defaultPrevented, answer: state.answer };
    };
    return { panel, field, enter };
}
const WRITTEN = 'Not this file,\nthe one beside it';
const SENT = { action: 'accept', content: { instruction: WRITTEN } };

describe.each<[string, AparteKit | null]>([['with aparté\'s look', aparteKit], ['with no kit', null]])('%s', (_, kit) => {
    it('Shift+Enter goes to the next line, Enter sends', async () => {
        aparteGlobalConfig.setKit(kit);
        const { field, enter } = approval();
        expect(field.localName, 'a field that can hold a second line').toBe('textarea');
        write(field, WRITTEN);
        expect(await enter({ shiftKey: true }), 'left to the field').toEqual({ taken: false, answer: undefined });
        expect(await enter()).toEqual({ taken: true, answer: SENT });
    });

    it('with submit-on-enter="false", Enter goes to the next line and Shift+Enter sends', async () => {
        aparteGlobalConfig.setKit(kit);
        const { field, enter } = approval(false);
        write(field, WRITTEN);
        expect(await enter()).toEqual({ taken: false, answer: undefined });
        expect(await enter({ shiftKey: true })).toEqual({ taken: true, answer: SENT });
    });
});

it('Enter in an empty field sends nothing, and writes no blank line', async () => {
    const { enter } = approval();
    expect(await enter()).toEqual({ taken: true, answer: undefined });
});

it('the Enter that ends a word being composed is left to the keyboard', async () => {
    const { field, enter } = approval();
    write(field, WRITTEN);
    expect(await enter({ isComposing: true })).toEqual({ taken: false, answer: undefined });
    expect(await enter({ keyCode: 229 } as KeyboardEventInit), 'Safari says it this way').toEqual({ taken: false, answer: undefined });
});

it('put aside, nothing goes', async () => {
    const { panel, field, enter } = approval();
    write(field, WRITTEN);
    byName(panel, 'button', 'Hide for now').click();
    expect((await enter()).answer).toBeUndefined();
    byName(panel, 'button', 'Waiting for your answer').click();
    expect((await enter()).answer).toEqual(SENT);
});
