// @vitest-environment jsdom
/**
 * A reply the page interrupted says so.
 *
 * The conversation controller saves a reply being written when the page closes, marked
 * `interrupted: 'page'`. Reloaded, that reply is shorter than it would have been, and without
 * a note it reads as a finished one — the same lie the cut-off note exists to avoid. The note
 * is the same quiet line, worded for what happened, on every path a stored reply comes back by.
 */
import { describe, it, expect, afterEach } from 'vitest';
import '../aparte-chat-bubble.js';
import '../../viewport/aparte-chat-viewport.js';
import { aparteGlobalConfig } from '../../../config/index.js';
import type { AparteMessage } from '../../../types/index.js';

type BubbleEl = HTMLElement & { updateMessage(u: Partial<AparteMessage>): void };
type ViewportEl = HTMLElement & {
    appendMessage(m: AparteMessage): void;
    setMessages(m: AparteMessage[]): void;
    updateMessage(id: string, u: Partial<AparteMessage>): void;
};

const note = (root: HTMLElement) => root.querySelector<HTMLElement>('.aparte-finish-note');
const TEXT = 'This reply was interrupted.';

function bubble(streaming = false): BubbleEl {
    const el = document.createElement('aparte-chat-bubble') as BubbleEl;
    el.setAttribute('data-role', 'assistant');
    el.setAttribute('message-id', 'a1');
    if (streaming) el.setAttribute('streaming', '');
    document.body.appendChild(el);
    return el;
}

const reply = (extra: Partial<AparteMessage> = {}): AparteMessage =>
    ({ id: 'a1', role: 'assistant', content: 'Once upon a', timestamp: 2, status: 'completed', ...extra });

afterEach(() => {
    aparteGlobalConfig.reset();
    document.body.innerHTML = '';
});

describe('the interrupted note', () => {
    it('shows under a reply the page interrupted', () => {
        const el = bubble();
        el.updateMessage({ status: 'completed', interrupted: 'page' });
        expect(note(el)?.textContent).toBe(TEXT);
    });

    it('keeps the cut-off wording for a reply that ended on length', () => {
        const el = bubble();
        el.updateMessage({ status: 'completed', finishReason: 'length' });
        expect(note(el)?.textContent).toBe("Cut off at the model's length limit.");
    });

    it('is not drawn while the reply streams, nor on a user message', () => {
        const live = bubble(true);
        live.updateMessage({ interrupted: 'page' });
        expect(note(live)).toBeNull();
        const mine = document.createElement('aparte-chat-bubble') as BubbleEl;
        mine.setAttribute('data-role', 'user');
        document.body.appendChild(mine);
        mine.updateMessage({ interrupted: 'page' });
        expect(note(mine)).toBeNull();
    });

    it('leaves when the mark does', () => {
        const el = bubble();
        el.updateMessage({ status: 'completed', interrupted: 'page' });
        el.updateMessage({ interrupted: undefined });
        expect(note(el)).toBeNull();
    });

    it('appears when a stored conversation is restored, and through a viewport update', () => {
        const vp = document.createElement('aparte-chat-viewport') as ViewportEl;
        document.body.appendChild(vp);
        vp.setMessages([{ id: 'u1', role: 'user', content: 'q', timestamp: 1 }, reply({ interrupted: 'page' })]);
        expect(note(vp.querySelector<HTMLElement>('aparte-chat-bubble[message-id="a1"]')!)?.textContent).toBe(TEXT);

        vp.appendMessage(reply({ id: 'a2', timestamp: 3 }));
        const second = vp.querySelector<HTMLElement>('aparte-chat-bubble[message-id="a2"]')!;
        expect(note(second)).toBeNull();
        vp.updateMessage('a2', { interrupted: 'page' });
        expect(note(second)?.textContent).toBe(TEXT);
    });

    it('reads its words from the locale', () => {
        aparteGlobalConfig.setLocale({ ...aparteGlobalConfig.getLocale(), responseInterrupted: 'Réponse interrompue.' });
        const el = bubble();
        el.updateMessage({ status: 'completed', interrupted: 'page' });
        expect(note(el)?.textContent).toBe('Réponse interrompue.');
    });
});
