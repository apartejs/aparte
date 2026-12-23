/**
 * The bubble last found for a message, kept so a streamed chunk does not search the thread again:
 * on 500 messages that search was most of what a chunk cost.
 *
 * Kept only while it is still that message's bubble in this thread. A framework redraws, reuses an
 * element for another message, or takes it away, and each of those searches again.
 */
export class KeptBubble {
    private _bubble: Element | null = null;

    find(thread: Element, messageId: string, search: () => Element | null): Element | null {
        const kept = this._bubble;
        if (kept && kept.getAttribute('message-id') === messageId && thread.contains(kept)) return kept;
        return (this._bubble = search());
    }
}
