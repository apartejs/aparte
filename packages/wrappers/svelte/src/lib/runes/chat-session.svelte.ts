import { onDestroy, onMount, untrack } from 'svelte';
import {
    createChatSession, linkConversation,
    type AparteChatSession, type AparteConversationLinkOptions, type AparteConversationManager,
    type AparteMessage, type AparteSessionOptions, type AparteSessionSnapshot,
} from '@aparte/core';

export interface AparteSessionSetup extends AparteSessionOptions {
    /** Where the conversation is kept: opened on mount, or created by the first message. */
    conversation?: AparteConversationLinkOptions & { manager: AparteConversationManager };
}

/**
 * A chat session that lives as long as the component: made in its script, and closed when it is
 * destroyed — the reply is cut, and what came is saved. The options are read once: put the component
 * under `{#key id}` to open another conversation. For a reply that goes on after the component, make
 * the session yourself (`createChatSession`) and keep it.
 *
 * Give it to `<AparteChat {session}>`, or draw it yourself with {@link sessionSnapshot} and
 * {@link sessionMessage}.
 */
export function createAparteSession({ conversation, ...options }: AparteSessionSetup): AparteChatSession {
    const session = createChatSession(options);
    onMount(() => {
        if (!conversation) return;
        const { manager, ...link } = conversation;
        linkConversation(session, manager, link);
    });
    onDestroy(() => session.dispose());
    return session;
}

/** What the session is doing: its messages' ids, what waits, whether a reply is written. Not its text, so nothing is drawn again while one arrives. Read `current`. */
export function sessionSnapshot(session: AparteChatSession): { readonly current: AparteSessionSnapshot } {
    let current = $state.raw(session.getSnapshot());
    $effect(() => {
        const read = (): void => { current = session.getSnapshot(); };
        read();
        return session.subscribe(read);
    });
    return { get current() { return current; } };
}

/** One message, drawn again when it changes and only then. Read `current`. */
export function sessionMessage(session: AparteChatSession, id: () => string): { readonly current: AparteMessage | undefined } {
    let current = $state.raw(untrack(() => session.getMessage(id())));
    $effect(() => {
        const at = id();
        const read = (): void => { current = session.getMessage(at); };
        read();
        return session.subscribeMessage(at, read);
    });
    return { get current() { return current; } };
}
