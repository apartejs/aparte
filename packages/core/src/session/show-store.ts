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

/** The words of a turn that goes on elsewhere, for whoever follows one here: the composer's button, a gauge. */
const tellTheTurn = (store: ChatStore, type: 'aparte-message-start' | 'aparte-message-aborted', over = false): void => {
    const messageId = store.runningId;
    if (messageId !== null) store.tellThePage(type, { messageId, ...(type === 'aparte-message-start' ? { role: 'assistant' } : {}), ...(over ? {} : { switched: true }) });
};

/** On its own: made where the store that is left is in reach, it would hold on to it, and to every one before. */
const storeFor = (chat: Element): ChatStore => new ChatStore(() => resolveConfig(chat));

/** Give the chat `element` is in a store of its own to start from. `false` where there is no store to change. `toFill`: see the store's. */
export function showFreshStore(element: Element, { over = false, toFill = false }: { over?: boolean; toFill?: boolean } = {}): boolean {
    const next = storeFor(chatBoundaryOf(element) ?? element);
    next.toFill = toFill;
    return showStore(element, next, { over });
}

/**
 * The chat `element` is in draws `next` from now on. The one it leaves is heard no more: a turn still
 * running in it says here that it ended (`switched`: it did not, it is out of sight), so that nothing
 * goes on waiting for its end, and one running in `next` says that it started. `over`: the one left was
 * cut, and that is its end.
 */
export function showStore(element: Element, next: ChatStore, { over = false }: { over?: boolean } = {}): boolean {
    const chat = (chatBoundaryOf(element) ?? element) as Element & { viewport?: Element | null };
    const left = chatStoreNear(chat);
    if (!left || left === next) return left === next;
    tellTheTurn(left, 'aparte-message-aborted', over);
    left.speakThrough(() => { /* nobody shows it */ });
    left.seat(null);
    if (!giveStore(chat, next) && !giveStore(chat.viewport ?? chat.querySelector('aparte-chat-viewport'), next)) return false;
    next.seat(chat);
    tellTheTurn(next, 'aparte-message-start');
    for (const composer of chat.querySelectorAll('aparte-composer')) (composer as Element & { _followChat?(): void })._followChat?.();
    return true;
}
