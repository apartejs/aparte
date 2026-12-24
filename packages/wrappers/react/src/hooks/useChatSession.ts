'use client';

import { useEffect, useReducer, useRef, useState } from 'react';
import {
    createChatSession, linkConversation,
    type AparteChatSession, type AparteConversationLinkOptions, type AparteConversationManager,
    type AparteMessage, type AparteSessionOptions, type AparteSessionSnapshot,
} from '@aparte/core';

export interface UseChatSessionOptions extends AparteSessionOptions {
    /** Where the conversation is kept: opened on mount, or created by the first message. */
    conversation?: AparteConversationLinkOptions & { manager: AparteConversationManager };
}

/**
 * A chat session that lives as long as the component: made on the first render, and closed when it
 * unmounts — the reply is cut, and what came is saved. The options are read once: give the component
 * the conversation's id as its `key` to open another. For a reply that goes on after the component,
 * make the session yourself (`createChatSession`) and keep it.
 *
 * Give it to `<AparteChat session={session}>`, or draw it yourself with {@link useSessionSnapshot} and
 * {@link useChatMessage}.
 */
export function useChatSession(options: UseChatSessionOptions): AparteChatSession {
    const kept = useRef(options);
    const [session, renew] = useState(() => createChatSession(options));
    const linked = useRef<AparteChatSession | null>(null);
    useEffect(() => {
        // Mounted again after it was closed (`<Activity>` shown again): a new one, on the same conversation,
        // or with the same messages where none keeps them; and what was typed.
        if (session.disposed) {
            const { conversation, ...options } = kept.current;
            const next = createChatSession(conversation ? options : { ...options, initial: session.exportTree() });
            next.draft = session.draft;
            renew(next);
            return undefined;
        }
        const { conversation } = kept.current;
        if (conversation && linked.current !== session) {
            linked.current = session;
            const { manager, onCreated, ...link } = conversation;
            linkConversation(session, manager, {
                ...link,
                onCreated: (id) => {
                    kept.current = { ...kept.current, conversation: { ...conversation, id } };
                    onCreated?.(id);
                },
            });
        }
        return session.activate();
    }, [session]);
    return session;
}

const next = (n: number): number => n + 1;

/** What the session is doing: its messages' ids, what waits, whether a reply is written. Not its text, so nothing is drawn again while one arrives. */
export function useSessionSnapshot(session: AparteChatSession): AparteSessionSnapshot {
    const [, read] = useReducer(next, 0);
    useEffect(() => {
        const off = session.subscribe(read);
        // It may have moved between the render and here.
        read();
        return off;
    }, [session]);
    return session.getSnapshot();
}

/** One message, drawn again when it changes and only then. */
export function useChatMessage(session: AparteChatSession, id: string): AparteMessage | undefined {
    const [, read] = useReducer(next, 0);
    useEffect(() => {
        const off = session.subscribeMessage(id, read);
        read();
        return off;
    }, [session, id]);
    return session.getMessage(id);
}
