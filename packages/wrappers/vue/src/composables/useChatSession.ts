import { onMounted, onScopeDispose, onUnmounted, shallowRef, toRaw, toValue, watch, type MaybeRefOrGetter, type ShallowRef } from 'vue';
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
 * A chat session that lives as long as the component: made in its setup, and closed when it
 * unmounts — the reply is cut, and what came is saved. The options are read once: give the component
 * the conversation's id as its `:key` to open another. For a reply that goes on after the component,
 * make the session yourself (`createChatSession`) and keep it.
 *
 * Give it to `<AparteChat :session="session">`, or draw it yourself with {@link useSessionSnapshot} and
 * {@link useChatMessage}. One you make yourself and keep goes in a `shallowRef`: a `ref` types it as a plain object.
 */
export function useChatSession({ conversation, ...options }: UseChatSessionOptions): AparteChatSession {
    const session = createChatSession(options);
    onMounted(() => {
        if (!conversation) return;
        const { manager, ...link } = conversation;
        linkConversation(session, manager, link);
    });
    // Once the chat that shows it is gone, which `onBeforeUnmount` comes before.
    onUnmounted(() => session.dispose());
    return session;
}

/** A server draws once and never unmounts: a listener left there would be kept for ever. */
const onServer = typeof document === 'undefined';

/** What the session is doing: its messages' ids, what waits, whether a reply is written. Not its text, so nothing is drawn again while one arrives. */
export function useSessionSnapshot(session: AparteChatSession): Readonly<ShallowRef<AparteSessionSnapshot>> {
    const held = toRaw(session);
    const snapshot = shallowRef(held.getSnapshot());
    if (!onServer) onScopeDispose(held.subscribe(() => { snapshot.value = held.getSnapshot(); }));
    return snapshot;
}

/** One message, drawn again when it changes and only then. */
export function useChatMessage(session: AparteChatSession, id: MaybeRefOrGetter<string>): Readonly<ShallowRef<AparteMessage | undefined>> {
    const held = toRaw(session);
    const message = shallowRef(held.getMessage(toValue(id)));
    watch(() => toValue(id), (now, _before, onCleanup) => {
        const read = (): void => { message.value = held.getMessage(now); };
        read();
        if (!onServer) onCleanup(held.subscribeMessage(now, read));
    }, { immediate: true });
    return message;
}
