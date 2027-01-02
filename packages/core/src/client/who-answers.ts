/**
 * A chat is answered once. What its developer is told, once on the console, when it is answered twice, or by nobody.
 */
import { warnOnce } from '../roles/page.js';
import type { AparteSendEventDetail } from '../types/events.js';
import { chatBoundaryOf } from '../utils/chat-boundary.js';
import { answers, givenSession, startedClients, type StartedClient } from './chat-parts.js';

/** An app's listener may wait for something of its own before it reads the message. */
const WAITS_MS = 5000;
const told = new WeakSet<Element>();

/**
 * A message of `chat` is about to go. With no client for it and no session given to it, it is the app that answers, and
 * to answer it has to read what was written: a message nobody has read a while later is lost, and the chat says nothing.
 * Reading is the one sign there is, since a page does not tell who listens to an event. Returns what to send.
 */
export function watchAnswer(from: Element, detail: AparteSendEventDetail): AparteSendEventDetail {
    const { targetId, content } = detail;
    const chat = chatBoundaryOf(from) ?? (targetId ? from.ownerDocument.getElementById(targetId) : null) ?? from;
    if (told.has(chat) || givenSession(chat) || [...startedClients()].some((client) => answers(client, chat, targetId))) return detail;
    const read = (value: string): void => {
        clearTimeout(timer);
        // Kept in a store that freezes what it holds, it stays as it is.
        Reflect.defineProperty(detail, 'content', { value, writable: true, enumerable: true, configurable: true });
    };
    const timer = setTimeout(() => {
        told.add(chat);
        console.warn('[aparte] A message was sent and nobody answers this chat: no client is started for it, and nothing read the message. '
            + 'Start one, new AparteClient().start() (in a framework: useAparteClient, createAparteClient or provideAparte), or listen to aparte-send and answer it yourself.', chat);
    }, WAITS_MS);
    return Object.defineProperty(detail, 'content', { get: () => { read(content); return content; }, set: read, enumerable: true, configurable: true });
}

/** `me` takes a message of `chat`: another that takes it too asks the model as well, and the person reads two replies. */
export function warnIfAnsweredTwice(me: StartedClient, chat: Element, named: string | undefined): void {
    const all = [...startedClients()].filter((client) => !client.given && answers(client, chat, named));
    // One of another version says it as it starts.
    if (!all.some((client) => client !== me && !(client.page && me.page && client.config !== me.config))) return;
    warnOnce('Two clients answer the same chat, so each message gets two replies. Keep one: useAparteClient, createAparteClient and '
        + 'provideAparte start one already, and take its options; remove the new AparteClient().start() beside it. '
        + 'For two chats, give each client the id of its own: scopeToTargetId.');
}
