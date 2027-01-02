/**
 * A page shows a session: the transcript draws it, the composer writes to it, the panel asks what it
 * waits for. The session goes on when it is shown no more.
 */
import { AparteConfig, aparteGlobalConfig } from '../config/aparte-config.js';
import { attachConfig, configOn, detachConfig, resolveConfig } from '../config/config-context.js';
import { chatIdOf } from '../interop/chat-events.js';
import { internalsOf } from '../session/session-internals.js';
import { showFreshStore, showStore } from '../session/show-store.js';
import type { AparteAbortEventDetail, AparteContinueEventDetail, AparteEditEventDetail, AparteRetryEventDetail, AparteSendEventDetail } from '../types/events.js';
import type { AparteChatSession, AparteUnsubscribe } from '../types/session.js';
import { chatBoundaryOf, chatStoreNear } from '../utils/chat-boundary.js';
import { askOnPage, askUnseen } from './approval-request.js';
import { giveSession, keepsOf, startedClients, type StartedClient } from './chat-parts.js';
import { pagePorts } from './page-ports.js';
import { drawnByAnother } from '../utils/other-version.js';
import { warnOnce } from '../roles/page.js';

type Chat = HTMLElement & { viewport?: HTMLElement | null };
type Composer = HTMLElement & { value: string; setValue(value: string): void; readonly attachments: File[]; addAttachments(files: File[]): void; clearAttachments(): void; _backToField(messages: unknown[]): void };

/** What takes a session off the chat it is on, by chat and by session. */
const shownIn = new WeakMap<Element, () => void>();
const places = new WeakMap<AparteChatSession, { readonly chat: Element; leave(): void; readonly letGo: () => boolean }>();
/** The files picked beside a session's draft, which go with it. */
const picked = new WeakMap<AparteChatSession, File[]>();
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
    if (drawnByAnother()) warnOnce('This chat is drawn by another version of aparté, loaded first, which shows no session. Load this one first.');
    shownIn.get(chat)?.();
    const before = places.get(session);
    if (before && before.chat !== chat) {
        // Once whoever changes both chats is done: one that takes another session, or is asked for none, held this
        // one no longer. One that left the page with its framework has nobody to take it back.
        queueMicrotask(() => {
            if (!before.chat.isConnected || shownIn.has(before.chat) || before.letGo()) return;
            console.warn('[aparte] This session is shown in another chat of the page: it leaves that one. One session shows in one chat at a time.');
        });
        before.leave();
    }
    const { store, turn, sit, onDispose } = internalsOf(session);
    if (!chat.id) chat.id = `aparte-session-${++ids}`;
    // A session with a page's config brings it, to draw with. One with the logic's alone leaves the chat its own.
    const own = session.config instanceof AparteConfig && resolveConfig(chat) !== session.config ? session.config : null;
    const words = (): AparteConfig => (session.config instanceof AparteConfig ? session.config : resolveConfig(chat) ?? aparteGlobalConfig);
    const composer = (): Composer | null => chat.querySelector<Composer>('aparte-composer');

    // What the chat showed is left first: its conversation is saved, its reply goes on where there is one to
    // come back to, and is cut where nobody could.
    const shown = chatStoreNear(chat);
    const keeps = keepsOf(chat);
    keeps?.away();
    if (shown && shown !== store && chatStoreNear(chat) === shown) shown.stop('page');
    // Then its config: what is left is saved where it was kept.
    const had = configOn(chat);
    if (own) attachConfig(chat, own);
    const takeBack = giveSession(chat, session);
    /** Answered here, for whoever counts the clients of the page: a widget's copy of core too. */
    const claim: StartedClient = {
        given: true,
        // Off the page, it claims nothing: another chat may go by its id since.
        get config() { return chat.isConnected ? words() : undefined as never; },
        get page() { return chat.isConnected; },
        get scope() { return chat.isConnected ? chat.id : undefined as never; },
    };
    startedClients().add(claim);
    sit(pagePorts({ at: (chat.viewport ?? chat.querySelector('aparte-chat-viewport') ?? chat) as HTMLElement, away: null }, words(), {
        turnDone: () => { /* the model's window is the client's to read */ },
        runsElsewhere: () => false,
        session: () => session,
        // The composer sends what waits its turn, through the page's own events; the session does where there is none.
    }), () => composer() === null);
    store.waits.later = false;
    showStore(chat, store);
    // Held after a Stop or an error, or typed and not sent: back in the field.
    composer()?.setValue(session.draft);
    composer()?.clearAttachments();
    const files = picked.get(session);
    if (files?.length) composer()?.addAttachments(files);
    if (store.queue.held) composer()?._backToField(store.queue.take());

    const off: AparteUnsubscribe[] = [];
    /** Whether an event is for this chat: by the id it names, or because it came up through it. */
    const ours = (event: Event, detail: { targetId?: string | undefined } | null | undefined): boolean =>
        (detail?.targetId ? detail.targetId === (chatIdOf(chat) ?? chat.id) : event.composedPath().includes(chat));
    const hear = <T extends { targetId?: string }>(type: string, run: (detail: T) => void): void => {
        const listener = (event: Event): void => {
            const { detail } = event as CustomEvent<T>;
            // Off the page and never let go of: another chat may go by its id since.
            if (chat.isConnected && ours(event, detail)) run(detail);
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
        void turn.retry(messageId, { ...(modelId ? { modelId } : {}), ...(providerId ? { providerId } : {}) }));
    hear<AparteEditEventDetail>('aparte-edit', ({ messageId, content }) => void turn.edit(messageId, content, 'branch'));
    hear<AparteContinueEventDetail>('aparte-continue', ({ messageId }) => void session.continue(messageId));
    const onAbort = (event: Event): void => {
        const { targetId, conversationId } = (event as CustomEvent<AparteAbortEventDetail | null>).detail ?? {};
        const from = chatBoundaryOf(event.target instanceof Element ? event.target : null);
        // One that names nothing, and came up through no other chat, stops what is on the page.
        const mine = conversationId !== undefined ? conversationId === store.conversationId
            : targetId ? targetId === (chatIdOf(chat) ?? chat.id) : from === null || from === chat;
        if (mine && chat.isConnected) session.stop();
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
        picked.set(session, [...composer()?.attachments ?? []]);
        // The person was here, and may be back: what it asks from now on waits for them.
        store.waits.later = words().canAskNear(chat);
        for (const undo of off.splice(0)) undo();
        if (store.waits.later) askUnseen(store.waits, words(), () => store.conversationId ?? undefined);
        startedClients().delete(claim);
        takeBack();
        showFreshStore(chat);
        // A framework's list is emptied with it.
        chatStoreNear(chat)?.clear();
        composer()?.setValue('');
        composer()?.clearAttachments();
        sit(null);
        if (own) {
            if (had) attachConfig(chat, had);
            else detachConfig(chat);
        }
        keeps?.back();
    };
    let letGo = false;
    shownIn.set(chat, leave);
    places.set(session, { chat, leave, letGo: () => letGo });
    // Ended by whoever made it: the chat is free again.
    off.push(onDispose(leave));
    return () => { letGo = true; leave(); };
}
