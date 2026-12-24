import { DestroyRef, Injector, afterNextRender, assertInInjectionContext, effect, inject, signal, type Signal } from '@angular/core';
import {
    createChatSession, linkConversation,
    type AparteChatSession, type AparteConversationLinkOptions, type AparteConversationManager,
    type AparteMessage, type AparteSessionOptions, type AparteSessionSnapshot,
} from '@aparte/core';

export interface InjectChatSessionOptions extends AparteSessionOptions {
    /** Where the conversation is kept: opened once the component is drawn, or created by the first message. */
    conversation?: Omit<AparteConversationLinkOptions, 'id'> & {
        manager: AparteConversationManager;
        /**
         * The conversation to open. A function for an id that comes by an input of the component,
         * `() => this.id()`: an input has no value yet when a field is made, so it is read as the
         * conversation opens. None: the first message creates one.
         */
        id?: AparteConversationLinkOptions['id'] | (() => AparteConversationLinkOptions['id']);
    };
}

/**
 * A chat session that lives as long as the component (or the service) that injects it: made at once, and
 * closed when it is destroyed — the reply is cut, and what came is saved. The options are read once:
 * draw the component under `@for (id of [id]; track id)` to open another conversation, and give it the id
 * as `id: () => this.id()`. For a reply that goes on after the component, make the session yourself
 * (`createChatSession`) and keep it.
 *
 * Give it to `<aparte-chat [session]="session">`, or draw it yourself with {@link sessionSnapshot} and
 * {@link chatMessage}. Call it in an injection context: a field, or a constructor.
 */
export function injectChatSession({ conversation, ...options }: InjectChatSessionOptions): AparteChatSession {
    assertInInjectionContext(injectChatSession);
    const session = createChatSession(options);
    inject(DestroyRef).onDestroy(() => session.dispose());
    // Never on a server: a conversation is opened once there is somebody to show it to.
    if (conversation) {
        const { manager, id, ...link } = conversation;
        afterNextRender(() => {
            if (session.disposed) return;
            const open = typeof id === 'function' ? id() : id;
            linkConversation(session, manager, { ...link, ...(open === undefined ? {} : { id: open }) });
        });
    }
    return session;
}

/** What the session is doing: its messages' ids, what waits, whether a reply is written. Not its text, so nothing is drawn again while one arrives. */
export function sessionSnapshot(session: AparteChatSession): Signal<AparteSessionSnapshot> {
    assertInInjectionContext(sessionSnapshot);
    const snapshot = signal(session.getSnapshot());
    inject(DestroyRef).onDestroy(session.subscribe(() => snapshot.set(session.getSnapshot())));
    return snapshot.asReadonly();
}

/** One message, drawn again when it changes and only then. `id` may read a signal. */
export function chatMessage(session: AparteChatSession, id: () => string): Signal<AparteMessage | undefined> {
    assertInInjectionContext(chatMessage);
    const message = signal<AparteMessage | undefined>(undefined);
    effect((onCleanup) => {
        const at = id();
        const read = (): void => message.set(session.getMessage(at));
        read();
        onCleanup(session.subscribeMessage(at, read));
    }, { injector: inject(Injector) });
    return message.asReadonly();
}
