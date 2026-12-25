/**
 * Importing an element's class defines nothing; the root defines the chat's, once, and `/all` the rest.
 *
 * `package.json` names the root as the only file with side effects, so a bundler drops a
 * `customElements.define` sitting at the top level of any other: the tag would stay an unknown
 * element in the page, with no error anywhere.
 *
 * `vitest.elements.ts` leaves this file alone: it needs a page nothing has defined yet.
 */
import { describe, expect, it, vi } from 'vitest';

/** In the order a page has always seen: an element upgrades when its tag is defined. */
const THE_ROOT = [
    'option', 'optgroup', 'select', 'progress-spinner', 'icon', 'elicitation', 'chat', 'chat-bubble',
    'chat-status', 'chat-viewport', 'composer', 'composer-input', 'composer-send', 'composer-cancel',
    'composer-attachments', 'composer-add-attachment', 'composer-action', 'composer-toolbar',
].map((name) => `aparte-${name}`);
/** Around the chat: `/all`, or the function of one. */
const THE_REST = ['conversation-list', 'suggestions', 'context', 'scroll-rail', 'sidebar', 'split', 'launcher'].map((name) => `aparte-${name}`);

describe('defining the elements', () => {
    it('importing a class defines nothing', async () => {
        const { AparteChatStatus } = await import('../components/status/aparte-chat-status.js');
        expect(AparteChatStatus).toBeTypeOf('function');
        expect(customElements.get('aparte-chat-status')).toBeUndefined();
    });

    it('importing the root defines the chat, and nothing around it', async () => {
        const define = vi.spyOn(customElements, 'define');
        await import('../index.js');
        expect(define.mock.calls.map(([tag]) => tag)).toEqual(THE_ROOT);
        define.mockRestore();
    });

    it('importing /all defines the rest', async () => {
        const define = vi.spyOn(customElements, 'define');
        await import('../all.js');
        expect(define.mock.calls.map(([tag]) => tag)).toEqual(THE_REST);
        define.mockRestore();
    });

    it('a second call defines nothing more, and leaves a tag another copy took', async () => {
        const define = vi.spyOn(customElements, 'define');
        const { defineAllElements } = await import('../elements.js');
        defineAllElements();
        expect(define).not.toHaveBeenCalled();
        define.mockRestore();
    });
});
