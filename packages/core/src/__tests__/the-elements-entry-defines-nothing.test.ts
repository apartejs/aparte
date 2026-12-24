/**
 * `@aparte/core/elements` hands out the elements and defines none of them: an app that shows one
 * keeps that one in its bundle, and says itself when its tag exists.
 *
 * `vitest.elements.ts` leaves this file alone: it needs a page nothing has defined yet, and the
 * cases follow one another on it, each defining a little more.
 */
import { describe, expect, it } from 'vitest';

const CHAT = [
    'icon', 'elicitation', 'chat', 'chat-bubble', 'chat-status', 'chat-viewport', 'composer', 'composer-input',
    'composer-send', 'composer-cancel', 'composer-attachments', 'composer-add-attachment', 'composer-action', 'composer-toolbar',
].map((name) => `aparte-${name}`);
const AROUND = ['conversation-list', 'suggestions', 'context', 'scroll-rail', 'sidebar', 'split', 'launcher'].map((name) => `aparte-${name}`);
/** Not core's to hand out: they are on their way to a package of their own. */
const FORM = ['select', 'option', 'optgroup', 'progress-spinner'].map((name) => `aparte-${name}`);

const defined = () => [...CHAT, ...AROUND, ...FORM].filter((tag) => customElements.get(tag));

describe('@aparte/core/elements', () => {
    it('importing it defines nothing', async () => {
        const entry = await import('../elements.js');
        expect(entry.AparteLauncher).toBeTypeOf('function');
        expect(defined()).toEqual([]);
    });

    it('one function defines one element', async () => {
        const { defineLauncher, AparteLauncher } = await import('../elements.js');
        defineLauncher();
        expect(defined()).toEqual(['aparte-launcher']);
        expect(document.createElement('aparte-launcher')).toBeInstanceOf(AparteLauncher);
    });

    it("defineChatElements() adds a chat's fourteen", async () => {
        const { defineChatElements } = await import('../elements.js');
        defineChatElements();
        expect(defined()).toEqual([...CHAT, 'aparte-launcher']);
    });

    it('a chat taken this way loads a picture its policy held, in place', async () => {
        const { defineChatElements } = await import('../elements.js');
        defineChatElements();
        document.body.innerHTML = '<a class="aparte-image-held" data-aparte-image="https://example.com/a.png" href="https://example.com/a.png" target="_blank">Load the image</a>';
        document.querySelector('a')!.click();
        expect(document.querySelector('a')).toBeNull();
        expect(document.querySelector('img')?.getAttribute('src')).toBe('https://example.com/a.png');
        document.body.innerHTML = '';
    });

    it('defineAllElements() adds the seven around it, and a second call does nothing more', async () => {
        const { defineAllElements } = await import('../elements.js');
        defineAllElements();
        expect(defined()).toEqual([...CHAT, ...AROUND]);
        expect(() => defineAllElements()).not.toThrow();
    });

    it('it has a class and a function for each, and the two that define several', async () => {
        const entry = await import('../elements.js');
        const pascal = (tag: string) => tag.replace(/^aparte-/, '').replace(/(^|-)(\w)/g, (_, __, letter: string) => letter.toUpperCase());
        const names = [...CHAT, ...AROUND].map(pascal);
        expect(Object.keys(entry).sort()).toEqual([...names.flatMap((name) => [`Aparte${name}`, `define${name}`]), 'defineChatElements', 'defineAllElements'].sort());
    });
});
