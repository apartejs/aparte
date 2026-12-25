/**
 * A message that leaves with the focus in it (Retry, an edit that is sent, another version) is
 * replaced by another: left to the browser, the focus falls to the page and a screen reader loses
 * its place. It goes on from the arrow that was pressed, on the version that came, else to the
 * transcript.
 */
import { cssEscape } from '../../utils/css-escape.js';
import { focused } from '../../roles/focus.js';

export interface FocusStays {
    /** An arrow of the message that has the focus asks for this one in its place. */
    goes(way: 'prev' | 'next', to: string | undefined): void;
    release(): void;
}
type Bubble = Element & { _goesOnFrom?(way: 'prev' | 'next'): void };

/** Nothing is watched while the focus is out of the messages. */
export function focusStays(thread: HTMLElement, surface: () => HTMLElement | null): FocusStays {
    let held: Element | null = null;
    let going: { way: 'prev' | 'next'; to: string } | null = null;
    const watch = new MutationObserver(() => {
        if (!held || held.isConnected) return;
        hold(null);
        if (focused() !== null || !thread.isConnected) return;
        surface()?.focus({ preventScroll: true });
        if (!going) return;
        const id = cssEscape(going.to);
        thread.querySelector<Bubble>(`aparte-chat-bubble[message-id="${id}"]`)?._goesOnFrom?.(going.way);
        going = null;
    });
    const hold = (bubble: Element | null): void => {
        if (bubble === held) return;
        watch.disconnect();
        held = bubble;
        // Up to the thread: a framework may wrap each message in an element, and take that one out.
        for (let at = bubble?.parentElement; at; at = at === thread ? null : at.parentElement) watch.observe(at, { childList: true });
    };
    const onFocusIn = (e: FocusEvent): void => {
        const bubble = (e.target as Element).closest('aparte-chat-bubble');
        hold(bubble?.closest('aparte-chat-viewport') === thread ? bubble : null); // a thread inside a message sees to its own
    };
    // Not as it happens: a message taken away says that it lost the focus too.
    const onFocusOut = (): void => { setTimeout(() => { if (held?.isConnected && !held.contains(focused())) hold(null); }, 0); };
    thread.addEventListener('focusin', onFocusIn);
    thread.addEventListener('focusout', onFocusOut);
    return {
        goes(way, to) { going = held && to !== undefined ? { way, to } : null; },
        release() {
            hold(null);
            thread.removeEventListener('focusin', onFocusIn);
            thread.removeEventListener('focusout', onFocusOut);
        },
    };
}
