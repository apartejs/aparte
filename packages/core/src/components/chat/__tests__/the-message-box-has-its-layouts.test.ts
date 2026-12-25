// @vitest-environment jsdom
/**
 * `composer-layout` on the bare element: the text on the line of its controls (`inline`, `under`), or
 * over them (`stacked`, `dock`).
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { AparteChat } from '../aparte-chat.js';
import type { AparteComposer } from '../../composer/aparte-composer.js';

const mount = (attributes = ''): AparteChat => {
    document.body.innerHTML = `<aparte-chat ${attributes}></aparte-chat>`;
    return document.querySelector<AparteChat>('aparte-chat')!;
};
/** The parts of the box in the order the DOM has them, those of the row in brackets. */
const order = (chat: Element): string => {
    const name = (el: Element) => el.tagName.toLowerCase().replace('aparte-composer-', '') || el.className;
    return [...chat.querySelector('.aparte-composer-shell')!.children]
        .map((el) => (el.classList.contains('aparte-composer-row') ? `[${[...el.children].map(name).join(' ')}]` : el.classList.contains('aparte-composer-queue') ? 'queue' : name(el))).join(' ');
};
const editor = (chat: Element) => chat.querySelector<HTMLElement>('.aparte-ci-editor')!;
const type = (chat: Element, text: string) => { editor(chat).textContent = text; editor(chat).dispatchEvent(new Event('input', { bubbles: true })); };

afterEach(() => { document.body.innerHTML = ''; });

describe('composer-layout', () => {
    it('is one line, and the text over its row when asked', () => {
        expect(order(mount('attachments'))).toBe('attachments [add-attachment input send]');
        expect(order(mount('attachments composer-layout="stacked"'))).toBe('attachments input [add-attachment send]');
        expect(order(mount('attachments composer-layout="under"'))).toBe('attachments [add-attachment input send]');
        expect(order(mount('attachments composer-layout="dock"'))).toBe('attachments input [add-attachment send]');
        expect(order(mount('composer-layout="a word of no layout"'))).toBe('[input send]');
    });

    it('can change, with the attachments on or off, and each part goes back to its place', () => {
        const chat = mount('attachments');
        chat.setAttribute('composer-layout', 'stacked');
        expect(order(chat)).toBe('attachments input [add-attachment send]');
        chat.removeAttribute('attachments');
        expect(order(chat)).toBe('input [send]');
        chat.setAttribute('attachments', '');
        expect(order(chat)).toBe('attachments input [add-attachment send]');
        chat.setAttribute('composer-layout', 'under');
        expect(order(chat)).toBe('attachments [add-attachment input send]');
        chat.setAttribute('composer-layout', 'dock');
        expect(order(chat)).toBe('attachments input [add-attachment send]');
        chat.removeAttribute('composer-layout');
        expect(order(chat)).toBe('attachments [add-attachment input send]');
    });

    it('keeps the same field, its text, its tokens and the focus', () => {
        const chat = mount();
        type(chat, 'Two words');
        editor(chat).focus();
        const field = chat.querySelector('aparte-composer-input')!;
        chat.setAttribute('composer-layout', 'stacked');
        expect(chat.querySelector('aparte-composer-input')).toBe(field);
        expect(editor(chat).textContent).toBe('Two words');
        expect(document.activeElement).toBe(editor(chat));
    });

    it('hands the text and its tokens to a field a framework draws in its place, in either order', () => {
        for (const first of ['the new one', 'the old one']) {
            const chat = mount();
            const old = chat.querySelector('aparte-composer-input')!;
            old.insertToken(0, 0, { kind: 'person', label: 'Marie', text: '@marie' });
            editor(chat).focus();
            const next = document.createElement('aparte-composer-input');
            const row = chat.querySelector('.aparte-composer-row')!;
            if (first === 'the new one') { row.before(next); old.remove(); } else { old.remove(); row.before(next); }
            expect(next.getTokens(), first).toEqual([expect.objectContaining({ kind: 'person', label: 'Marie', text: '@marie' })]);
            expect((chat.composer as AparteComposer).value, first).toBe('@marie');
            expect(document.activeElement, first).toBe(editor(next));
        }
    });

    it('a field that goes for good leaves nothing to the next one', async () => {
        const chat = mount();
        type(chat, 'Two words');
        chat.querySelector('aparte-composer-input')!.remove();
        await Promise.resolve();
        const next = document.createElement('aparte-composer-input');
        chat.querySelector('.aparte-composer-row')!.prepend(next);
        expect(editor(next).textContent).toBe('');
    });
});
