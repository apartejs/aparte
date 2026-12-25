/**
 * A question on the side: a second chat that has read the conversation, and that the conversation
 * never hears of.
 *
 * It is a second session (`createChatSession`) started from the messages of the first, shown in a
 * chat of its own (`attachSession`) for as long as the panel is open. No conversation holds it, so
 * nothing of it is saved, and the next question of the conversation is asked without it.
 */
import { attachSession, createChatSession, sessionOf } from '@aparte/core';
import type { AparteSuggestions } from '@aparte/core';
import { ASIDE_QUESTION, SALES_QUESTION } from './scenario';

/** `dialog` holds the chat of the side question, `chat` is the one it is asked about. */
export function wireAside(dialog: HTMLDialogElement, chat: HTMLElement): void {
    const side = dialog.querySelector<HTMLElement>('aparte-chat')!;
    const suggestions = dialog.querySelector<AparteSuggestions>('aparte-suggestions')!;
    let close: (() => void) | undefined;
    // Asked once, it has nothing more to offer.
    side.addEventListener('aparte-suggestion', () => queueMicrotask(() => { suggestions.suggestions = []; }));

    // Opened by its button (`data-aparte-dialog-open`), closed by its own, Escape or a click beside it.
    new MutationObserver(() => {
        if (!dialog.open) {
            close?.();
            close = undefined;
            return;
        }
        const main = sessionOf(chat);
        if (!main || close) return;
        // A reply still being written is not a thing said yet.
        const read = main.getMessages().filter((message) => !message.isStreaming);
        const session = createChatSession({ config: main.config, initial: read });
        const leave = attachSession(side, session);
        // It has read them; the person has too, a few centimetres away.
        for (const bubble of side.querySelectorAll<HTMLElement>('aparte-chat-bubble')) bubble.hidden = true;
        suggestions.suggestions = read[0]?.content === SALES_QUESTION ? [{ label: ASIDE_QUESTION, prompt: ASIDE_QUESTION }] : [];
        close = () => {
            leave();
            session.dispose();
        };
        side.querySelector<HTMLElement>('aparte-composer-input')?.focus();
    }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
}
