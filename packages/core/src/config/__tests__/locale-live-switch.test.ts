// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';

/**
 * A locale switch is documented as LIVE. From the localization guide, verbatim:
 * "A locale switch is live: mounted components re-render immediately" — with a
 * language-toggle example — and `setLocale` says the same in its own comment,
 * which is why it calls `_notify()`.
 *
 * It kept only half of that. `setLocale` did notify; the components ignored most
 * of it, so a switch left a BILINGUAL interface: the action-bar labels changed
 * language while the bubble's name still read "You", the branch arrows kept their
 * old `aria-label`, and a chat already mounted never flipped to RTL. Only a reload
 * fixed it, because a reload rebuilds the elements.
 *
 * These are the strings a switch has to reach. One file, because the promise is
 * one sentence: what is mounted follows the locale.
 */

import '../../components/bubble/aparte-chat-bubble.js';
import '../../components/composer/aparte-composer.js';
import '../../components/viewport/aparte-chat-viewport.js';
import '../../components/conversation-list/aparte-conversation-list.js';
import { aparteGlobalConfig } from '../aparte-config.js';
import { APARTE_DEFAULT_LOCALE, type AparteLocale } from '../locale.js';
import { part } from '../../__tests__/role-hooks.js';

/** A locale that differs in every string this file asserts on. */
const FR: AparteLocale = {
    ...APARTE_DEFAULT_LOCALE,
    roleNameUser: 'Vous',
    roleNameAssistant: 'Assistant IA',
    previousResponse: 'Réponse précédente',
    nextResponse: 'Réponse suivante',
    messageActions: 'Actions du message',
    typing: 'Écrit…',
};

/** Same, plus a right-to-left reading direction. */
const AR: AparteLocale = { ...APARTE_DEFAULT_LOCALE, direction: 'rtl', roleNameUser: 'أنت' };

const mounted: HTMLElement[] = [];
function mount<T extends HTMLElement>(tag: string, attrs: Record<string, string> = {}): T {
    const el = document.createElement(tag) as T;
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    document.body.appendChild(el);
    mounted.push(el);
    return el;
}

afterEach(() => {
    while (mounted.length) mounted.pop()!.remove();
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
});

describe('a live locale switch reaches a mounted bubble', () => {
    it('renames it — the symptom that started this: the bubble still said "You"', () => {
        const bubble = mount('aparte-chat-bubble', { 'data-role': 'user', 'message-id': 'u1' });
        expect(bubble.querySelector('.aparte-name')?.textContent).toBe('You');

        aparteGlobalConfig.setLocale(FR);

        expect(bubble.querySelector('.aparte-name')?.textContent).toBe('Vous');
    });

    it('renames an assistant bubble too, and switches back on resetLocale()', () => {
        const bubble = mount('aparte-chat-bubble', { 'data-role': 'assistant', 'message-id': 'a1' });

        aparteGlobalConfig.setLocale(FR);
        expect(bubble.querySelector('.aparte-name')?.textContent).toBe('Assistant IA');

        aparteGlobalConfig.resetLocale();
        expect(bubble.querySelector('.aparte-name')?.textContent).toBe('Assistant');
    });

    it('leaves an explicit name attribute alone — the app outranks the locale', () => {
        const bubble = mount('aparte-chat-bubble', { 'data-role': 'user', 'message-id': 'u2', name: 'Paul' });

        aparteGlobalConfig.setLocale(FR);

        expect(bubble.querySelector('.aparte-name')?.textContent).toBe('Paul');
    });

    it('re-labels the branch arrows and the action toolbar (announced strings)', () => {
        aparteGlobalConfig.setBubbleActions({ copy: true });
        const bubble = mount('aparte-chat-bubble', { 'data-role': 'assistant', 'message-id': 'a2', content: 'Some words' });
        (bubble as HTMLElement & { setSiblings(count: number, index: number): void }).setSiblings(2, 1);

        aparteGlobalConfig.setLocale(FR);

        expect(bubble.querySelector('.aparte-branch-prev button')?.getAttribute('aria-label'))
            .toBe('Réponse précédente');
        expect(bubble.querySelector('.aparte-branch-next button')?.getAttribute('aria-label'))
            .toBe('Réponse suivante');
        expect(bubble.querySelector('.aparte-action-bar')?.getAttribute('aria-label'))
            .toBe('Actions du message');
    });

    it('re-labels the waiting indicator a screen reader is reading right now', () => {
        const bubble = mount('aparte-chat-bubble', { 'data-role': 'assistant', 'message-id': 'a3', streaming: '' });
        expect(bubble.querySelector('.aparte-waiting')?.textContent).toContain('Typing');

        aparteGlobalConfig.setLocale(FR);

        expect(bubble.querySelector('.aparte-waiting')?.textContent).toContain('Écrit…');
    });
});

describe('a live locale switch reaches a mounted viewport', () => {
    /**
     * The English default declares no direction, so core writes no `dir` at all and
     * the host's own reading direction inherits. The default used to be `'ltr'` and
     * core stamped it, which overrode a page that had said `<html dir="rtl">`.
     */
    it('writes no dir under the default locale, so the host direction inherits', () => {
        const vp = mount('aparte-chat-viewport');
        expect(vp.querySelector('.aparte-viewport-container')!.hasAttribute('dir')).toBe(false);
    });

    it('flips the reading direction to RTL without a reload', () => {
        const vp = mount('aparte-chat-viewport');

        aparteGlobalConfig.setLocale(AR);

        expect(vp.querySelector('.aparte-viewport-container')!.getAttribute('dir')).toBe('rtl');
    });

    it('and back to nothing — the attribute is removed, not reset to ltr', () => {
        const vp = mount('aparte-chat-viewport');
        aparteGlobalConfig.setLocale(AR);
        aparteGlobalConfig.resetLocale();
        expect(vp.querySelector('.aparte-viewport-container')!.hasAttribute('dir')).toBe(false);
    });

    it('honours a locale that pins LTR — the case the field exists for', () => {
        const vp = mount('aparte-chat-viewport');
        aparteGlobalConfig.setLocale({ ...APARTE_DEFAULT_LOCALE, direction: 'ltr' });
        expect(vp.querySelector('.aparte-viewport-container')!.getAttribute('dir')).toBe('ltr');
    });
});

describe('a live locale switch reaches a mounted composer', () => {
    /**
     * The direction stopped at the transcript: `dir` was applied by the viewport only,
     * so an RTL locale flipped the conversation and left the composer left-to-right —
     * input, send button and toolbar all on the wrong side. It is also what makes the
     * toolbar's documented placement idiom (`margin-inline-start: auto`) actually work:
     * a logical property in a subtree that inherits no direction is a no-op.
     */
    it('writes no dir under the default locale', () => {
        const composer = mount('aparte-composer');
        expect(composer.hasAttribute('dir')).toBe(false);
    });

    it('flips the composer to RTL without a reload', () => {
        const composer = mount('aparte-composer');

        aparteGlobalConfig.setLocale(AR);

        expect(composer.getAttribute('dir')).toBe('rtl');
    });

    it('and back to nothing — the attribute is removed, not reset to ltr', () => {
        const composer = mount('aparte-composer');
        aparteGlobalConfig.setLocale(AR);
        aparteGlobalConfig.resetLocale();
        expect(composer.hasAttribute('dir')).toBe(false);
    });

    it('carries the direction to a toolbar inside it — the row the idiom targets', () => {
        const composer = mount('aparte-composer');
        const toolbar = document.createElement('aparte-composer-toolbar');
        composer.appendChild(toolbar);

        aparteGlobalConfig.setLocale(AR);

        // Inherited, not stamped per element: one attribute on the composer is the
        // whole mechanism, so anything the consumer puts in the row follows.
        expect(composer.getAttribute('dir')).toBe('rtl');
        expect(toolbar.closest('[dir="rtl"]')).toBe(composer);
    });
});

describe('a live locale switch reaches a mounted conversation list', () => {
    /** The ⋯ button's accessible name comes straight from the locale. */
    const actionsLabelOf = (el: HTMLElement): string | null | undefined =>
        part(el, 'trigger').getAttribute('aria-label');

    it('re-labels its rows', () => {
        const list = mount<HTMLElement & { conversations: unknown[] }>('aparte-conversation-list');
        list.conversations = [{ id: 'c1', title: 'Une conversation', updatedAt: 1 }];
        expect(actionsLabelOf(list)).toBe(`${APARTE_DEFAULT_LOCALE.conversationActions}: Une conversation`);

        aparteGlobalConfig.setLocale({ ...FR, conversationActions: 'Actions de la conversation' });

        expect(actionsLabelOf(list)).toBe('Actions de la conversation: Une conversation');
    });

    it('re-labels an untitled row, whose title IS a locale string', () => {
        const list = mount<HTMLElement & { conversations: unknown[] }>('aparte-conversation-list');
        list.conversations = [{ id: 'c1', title: '', updatedAt: 1 }];
        expect(list.textContent).toContain(APARTE_DEFAULT_LOCALE.newChat);

        aparteGlobalConfig.setLocale({ ...FR, newChat: 'Nouvelle discussion' });

        expect(list.textContent).toContain('Nouvelle discussion');
    });
});
