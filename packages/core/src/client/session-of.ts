/**
 * The session of a chat of the page. The only file of the page that brings the public object: a chat
 * runs without it, so an app that never asks for one does not carry it.
 */
import { resolveConfig } from '../config/config-context.js';
import { chatIdOf } from '../interop/chat-events.js';
import type { ChatSession } from '../session/chat-session.js';
import { sessionOver, type ChatParts } from '../session/create-chat-session.js';
import { storeOf } from '../session/chat-store.js';
import type { AparteChatSession } from '../types/session.js';
import { chatBoundaryOf } from '../utils/chat-boundary.js';
import { answers, givenSession, startedClients, type StartedClient } from './chat-parts.js';

/** One per turn code, so one per conversation shown: a chat that opens another has another. */
const made = new WeakMap<ChatSession, AparteChatSession>();

function over(client: StartedClient, chat: Element, parts: ChatParts): AparteChatSession {
    const known = made.get(parts.turn);
    if (known && !known.disposed) return known;
    // A message sent by code waits for the reply, as in a session of the app's; an `aparte-send` cuts it. What
    // waits is the composer's to send, through `aparte-before-send`, where there is one.
    const session = sessionOver({ config: client.config, whenBusy: 'queue' }, { ...parts, sendsItself: () => !parts.store.hidden && chat.querySelector('aparte-composer') === null, over: () => parts.store.hidden && !parts.store.goesOn });
    made.set(parts.turn, session);
    return session;
}

/**
 * The session of the chat `node` is in, or is: the same messages, the same reply, the same questions,
 * read and driven by code. One for each conversation the chat shows, so ask again each time you act,
 * rather than keep it: one whose conversation was left refuses to act. The one you gave it, where you gave one (`attachSession`).
 * `null` when no `AparteClient` answers this chat.
 */
export function sessionOf(node: Element | null | undefined): AparteChatSession | null {
    // What a tool holds while no chat shows its conversation (`context.target`) is no element of a page: it has the store.
    const chat = chatBoundaryOf(node) ?? node?.closest?.('aparte-chat-viewport') ?? (storeOf(node)?.hidden ? node : null) ?? null;
    if (!chat) return null;
    const given = givenSession(chat);
    if (given) return given;
    const config = resolveConfig(chat), named = chatIdOf(chat) ?? (chat.id || undefined);
    const here = [...startedClients()].filter((client) => client.partsOf && answers(client, chat, named))
        // The chat's own config first: a page may have a client for each.
        .sort((a, b) => Number(b.config === config) - Number(a.config === config));
    for (const client of here) {
        const parts = client.partsOf!(chat);
        if (parts) return over(client, chat, parts);
    }
    const elsewhere = here.length > 0 ? undefined : [...startedClients()].find((client) => client.config === config && client.scope !== undefined && client.scope !== named);
    if (elsewhere) {
        console.warn(
            `[aparte] No client answers this chat${named ? ` ("${named}")` : ''}: the one started on its config is kept to "${elsewhere.scope}". `
            + `Start another with { config, scopeToTargetId: ${named ? `'${named}'` : 'the id you give the chat'} }, or start that one without scopeToTargetId.`,
        );
    }
    return null;
}
