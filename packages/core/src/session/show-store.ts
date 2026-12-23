/**
 * One conversation, one store: a chat of the page that opens another conversation draws another store.
 * What was left keeps its own, so its last words go where they belong, and no save of one conversation
 * can read the messages of another.
 */
import { resolveConfig } from '../config/config-context.js';
import { chatBoundaryOf, chatStoreNear } from '../utils/chat-boundary.js';
import { ChatStore } from './chat-store.js';

/** A slot, as a store's own (`offerStore`), and numbered with it. */
const SHOW = Symbol.for('aparte.showStore.2');
type Shows = { [SHOW]?: (store: ChatStore) => void };

/** `element` draws the store it is given from now on: a transcript, or a wrapper's host, which hands it to its transcript. */
export function takeStore(element: object, show: (store: ChatStore) => void): void {
    Object.defineProperty(element, SHOW, { value: show, configurable: true });
}
/** Make `element` draw `store`. `false`: it draws none that can be changed. */
export function giveStore(element: object | null | undefined, store: ChatStore): boolean {
    const show = (element as Shows | null | undefined)?.[SHOW];
    show?.(store);
    return show !== undefined;
}

/** The chat that says goodbye: heard until the turn it was in has said its end, once, then silent. */
function letGo(store: ChatStore): void {
    const silence = (): void => { store.speakThrough(() => { /* nobody shows it */ }); };
    if (store.streamingId === null) { silence(); return; }
    const off = store.hear((type) => {
        if (!/^aparte-message-(?:done|error|aborted)$/.test(type)) return;
        off();
        void Promise.resolve().then(silence);
    });
}

/** On its own: made where the store that is left is in reach, it would hold on to it, and to every one before. */
const storeFor = (chat: Element): ChatStore => new ChatStore(() => resolveConfig(chat));

/** Give the chat `element` is in a store of its own to start from. `false` where there is no store to change. */
export function showFreshStore(element: Element): boolean {
    const left = chatStoreNear(element);
    if (!left) return false;
    const chat = (chatBoundaryOf(element) ?? element) as Element & { viewport?: Element | null };
    const next = storeFor(chat);
    if (!giveStore(chat, next) && !giveStore(chat.viewport ?? chat.querySelector('aparte-chat-viewport'), next)) return false;
    letGo(left);
    for (const composer of chat.querySelectorAll('aparte-composer')) (composer as Element & { _followChat?(): void })._followChat?.();
    return true;
}
