import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { createChatSession, linkConversation } from '@aparte/core/logic';
import type {
    AparteChatSession, AparteConversationLink, AparteConversationLinkOptions, AparteConversationManager, AparteMessage,
    AparteSessionOptions, AparteSessionSnapshot,
} from '@aparte/core/logic';

export interface UseChatSessionOptions extends AparteSessionOptions {
    /** Where the conversation is kept: opened on mount, or created by the first message. */
    conversation?: AparteConversationLinkOptions & { manager: AparteConversationManager };
}

/** Tell the readers once per frame, however many words came. */
const eachFrame = (publish: () => void): (() => void) => {
    const id = requestAnimationFrame(publish);
    return () => cancelAnimationFrame(id);
};

function open({ conversation: _kept, ...options }: UseChatSessionOptions): AparteChatSession {
    if (!('ReadableStream' in globalThis)) {
        throw new Error('[aparte] @aparte/react-native needs Expo 58.1 or later: React Native alone cannot read a reply while it is written.');
    }
    return createChatSession({ ...options, ports: { schedule: eachFrame, ...options.ports } });
}

/**
 * A chat session that lives as long as the component, as `useChatSession` of `@aparte/react`: made on
 * the first render, closed when it unmounts — the reply is cut, and what came is saved. The options
 * are read once: give the component the conversation's id as its `key` to open another.
 *
 * On a phone it also saves when the app leaves the screen, since the system may end it from there.
 * The reply goes on for as long as the system lets the app run.
 */
export function useChatSession(options: UseChatSessionOptions): AparteChatSession {
    const kept = useRef(options);
    const [session, renew] = useState(() => open(options));
    const link = useRef<{ of: AparteChatSession; saved: AparteConversationLink } | null>(null);
    useEffect(() => {
        // Mounted again after it was closed: a new one, on the same conversation, with what was being typed.
        if (session.disposed) {
            const next = open(kept.current);
            next.draft = session.draft;
            renew(next);
            return undefined;
        }
        const { conversation } = kept.current;
        if (conversation && link.current?.of !== session) {
            const { manager, onCreated, ...rest } = conversation;
            // Somebody reads it from here on: a question asked before the chat is drawn waits for it.
            session.subscribe(() => undefined);
            link.current = {
                of: session,
                saved: linkConversation(session, manager, {
                    ...rest,
                    onCreated: (id) => {
                        kept.current = { ...kept.current, conversation: { ...conversation, id } };
                        onCreated?.(id);
                    },
                }),
            };
        }
        const watch = AppState.addEventListener('change', (state) => {
            if (state !== 'active') void link.current?.saved.save();
        });
        const release = session.activate();
        return () => {
            watch.remove();
            release();
        };
    }, [session]);
    return session;
}

/** What the session is doing: its messages' ids, what waits, whether a reply is written. Not its text, so nothing is drawn again while one arrives. */
export function useSessionSnapshot(session: AparteChatSession): AparteSessionSnapshot {
    const listen = useCallback((run: () => void) => session.subscribe(run), [session]);
    return useSyncExternalStore(listen, session.getSnapshot, session.getSnapshot);
}

/** One message, drawn again when it changes and only then. */
export function useChatMessage(session: AparteChatSession, id: string): AparteMessage | undefined {
    const listen = useCallback((run: () => void) => session.subscribeMessage(id, run), [session, id]);
    const read = useCallback(() => session.getMessage(id), [session, id]);
    return useSyncExternalStore(listen, read, read);
}
