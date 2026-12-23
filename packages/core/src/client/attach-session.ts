/**
 * A page shows a session: the transcript draws it, the composer writes to it, the panel asks what it
 * waits for. The session goes on when it is shown no more.
 */
import { AparteConfig, aparteGlobalConfig } from '../config/aparte-config.js';
import { attachConfig, detachConfig, resolveConfig } from '../config/config-context.js';
import { chatIdOf } from '../interop/chat-events.js';
import { internalsOf } from '../session/create-chat-session.js';
import { showFreshStore, showStore } from '../session/show-store.js';
import type { AparteAbortEventDetail, AparteContinueEventDetail, AparteEditEventDetail, AparteRetryEventDetail, AparteSendEventDetail } from '../types/events.js';
import type { AparteChatSession, AparteUnsubscribe } from '../types/session.js';
import { chatBoundaryOf } from '../utils/chat-boundary.js';
import { askOnPage } from './approval-request.js';
import { giveSession } from './chat-parts.js';
import { pagePorts } from './page-ports.js';

type Chat = HTMLElement & { viewport?: HTMLElement | null };
type Composer = HTMLElement & { value: string; setValue(value: string): void; _backToField(messages: unknown[]): void };

/** What takes a session off the chat it is on, by chat and by session. */
const shownIn = new WeakMap<Element, () => void>();
const places = new WeakMap<AparteChatSession, () => void>();
let ids = 0;

/**
 * Show `session` in the chat `root` is, is in, or holds. Another session given to the same chat takes
 * its place, and the one before goes on, unseen: its reply, its question, what waits its turn and what
 * was being typed are there when it is shown again. The function it returns empties the chat.
 *
 * While it is shown, no `AparteClient` answers this chat: the session does. One session shows in one
 * chat at a time.
 */
export function attachSession(root: Element, session: AparteChatSession): AparteUnsubscribe {
    const chat = (chatBoundaryOf(root) ?? root.querySelector('aparte-chat, [data-aparte-chat]') ?? root) as Chat;
    shownIn.get(chat)?.();
    if (places.has(session)) {
        console.warn('[aparte] This session is shown in another chat of the page: it leaves that one. One session shows in one chat at a time.');
        places.get(session)!();
    }
    const { store, sit } = internalsOf(session);
    if (!chat.id) chat.id = `aparte-session-${++ids}`;
    // A session with a page's config brings it, to draw with. One with the logic's alone leaves the chat its own.
    const own = session.config instanceof AparteConfig && resolveConfig(chat) !== session.config ? session.config : null;
    if (own) attachConfig(chat, own);
    const words = (): AparteConfig => (session.config instanceof AparteConfig ? session.config : resolveConfig(chat) ?? aparteGlobalConfig);
    const composer = (): Composer | null => chat.querySelector<Composer>('aparte-composer');

    const takeBack = giveSession(chat, session);
    sit(pagePorts((chat.viewport ?? chat.querySelector('aparte-chat-viewport') ?? chat) as HTMLElement, words(), {
        turnDone: () => { /* the model's window is the client's to read */ },
        runsElsewhere: () => false,
    }));
    showStore(chat, store);
    // Held after a Stop or an error, or typed and not sent: back in the field.
    composer()?.setValue(session.draft);
    if (store.queue.held) composer()?._backToField(store.queue.take());

    const off: AparteUnsubscribe[] = [];
    /** Whether an event is for this chat: by the id it names, or because it came up through it. */
    const ours = (event: Event, detail: { targetId?: string | undefined } | null | undefined): boolean =>
        (detail?.targetId ? detail.targetId === (chatIdOf(chat) ?? chat.id) : event.composedPath().includes(chat));
    const hear = <T extends { targetId?: string }>(type: string, run: (detail: T) => void): void => {
        const listener = (event: Event): void => {
            const { detail } = event as CustomEvent<T>;
            if (ours(event, detail)) run(detail);
        };
        window.addEventListener(type, listener);
        off.push(() => window.removeEventListener(type, listener));
    };
    hear<AparteSendEventDetail>('aparte-send', ({ content, files, tokens, meta, modelId, providerId }) => {
        session.draft = '';
        void session.send({
            content, ...(files ? { files } : {}), ...(tokens ? { tokens } : {}), ...(meta ? { meta } : {}),
            ...(modelId ? { modelId } : {}), ...(providerId ? { providerId } : {}),
        });
    });
    hear<AparteRetryEventDetail>('aparte-retry', ({ messageId, modelId, providerId }) =>
        void session.retry(messageId, { ...(modelId ? { modelId } : {}), ...(providerId ? { providerId } : {}) }));
    hear<AparteEditEventDetail>('aparte-edit', ({ messageId, content }) => void session.edit(messageId, content));
    hear<AparteContinueEventDetail>('aparte-continue', ({ messageId }) => void session.continue(messageId));
    const onAbort = (event: Event): void => {
        const { targetId } = ((event as CustomEvent<AparteAbortEventDetail | null>).detail ?? {}) as { targetId?: string };
        // One that names no chat stops what is on the page.
        if (!targetId || targetId === (chatIdOf(chat) ?? chat.id)) session.stop();
    };
    window.addEventListener('aparte-abort', onAbort);
    off.push(() => window.removeEventListener('aparte-abort', onAbort));
    // Last: what a closed page left waiting is asked now that there is somebody to ask.
    off.push(askOnPage(store.waits, chat, words()));
    void session.resume();

    const leave = (): void => {
        if (shownIn.get(chat) !== leave) return;
        shownIn.delete(chat);
        places.delete(session);
        session.draft = composer()?.value ?? '';
        for (const undo of off.splice(0)) undo();
        takeBack();
        showFreshStore(chat);
        composer()?.setValue('');
        sit(null);
        if (own) detachConfig(chat);
    };
    shownIn.set(chat, leave);
    places.set(session, leave);
    return leave;
}
