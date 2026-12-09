// @vitest-environment jsdom
/**
 * `AparteAction.whileBusy: 'disable'`: a registered action that starts a turn ("Regenerate
 * with…") is disabled when Regenerate and Edit are — while a reply is being written in the
 * transcript, or while the AI is off for the conversation. An action without it is left as is.
 */
import { describe, it, expect, afterEach } from 'vitest';
import '../aparte-chat-bubble.js';
import { aparteGlobalConfig } from '../../../config/index.js';

interface BubbleEl extends HTMLElement { setContent(c: string): void; setTranscriptBusy(b: boolean): void }

function reply(): BubbleEl {
    const el = document.createElement('aparte-chat-bubble') as BubbleEl;
    el.setAttribute('data-role', 'assistant');
    el.setAttribute('message-id', 'a1');
    document.body.appendChild(el);
    el.setContent('An answer.');
    return el;
}
const button = (el: HTMLElement, id: string) => el.querySelector<HTMLButtonElement>(`[data-action="custom:${id}"]`)!;

afterEach(() => {
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
});

describe('whileBusy: disable', () => {
    it('disables the action while a reply is being written, and only then', () => {
        aparteGlobalConfig.registerAction({ id: 'again', label: 'Again', zones: ['bubble'], whileBusy: 'disable' });
        aparteGlobalConfig.registerAction({ id: 'share', label: 'Share', zones: ['bubble'] });
        const el = reply();
        expect(button(el, 'again').disabled).toBe(false);
        el.setTranscriptBusy(true);
        expect(button(el, 'again').disabled).toBe(true);
        expect(button(el, 'share').disabled, 'an action without it').toBe(false);
        el.setTranscriptBusy(false);
        expect(button(el, 'again').disabled).toBe(false);
    });

    it('disables the action while the AI is off, as Regenerate is', () => {
        aparteGlobalConfig.registerAction({ id: 'again', label: 'Again', zones: ['bubble'], whileBusy: 'disable' });
        aparteGlobalConfig.setAutoReply(false);
        expect(button(reply(), 'again').disabled).toBe(true);
    });
});
