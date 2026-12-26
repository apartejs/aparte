import { ref, computed, onBeforeUnmount, type Ref } from 'vue';
import {
    aparteGlobalConfig,
    type AparteConfig,
    AparteConversationManager,
    type AparteConversation,
    type AparteStorageAdapter,
    type ConversationManagerOptions,
} from '@aparte/core';
import type { AparteMessage } from '../types.js';

/**
 * Vue-reactive wrapper around the core `AparteConversationManager`. The active
 * conversation is owned by the chat component's controller; switch by binding
 * `conversationId` on `<AparteChat>`. Vue equivalent of Angular's
 * `ConversationManagerService`.
 */
export function useConversationManager() {
    let manager: AparteConversationManager | null = null;
    let unsub: (() => void) | null = null;

    const conversations = ref<AparteConversation[]>([]) as Ref<AparteConversation[]>;
    const activeId = ref<string | null>(null);

    // In the manager's own order (`orderBy`), most recent change first without one.
    const byOrder = (a: AparteConversation, b: AparteConversation): number =>
        manager?.compare(a, b) ?? b.updatedAt - a.updatedAt;
    const activeConversations = computed(() =>
        conversations.value.filter((c) => !c.archivedAt).sort(byOrder),
    );
    const archivedConversations = computed(() =>
        conversations.value.filter((c) => !!c.archivedAt).sort(byOrder),
    );
    const activeConversation = computed(() =>
        activeId.value ? conversations.value.find((c) => c.id === activeId.value) ?? null : null,
    );

    onBeforeUnmount(() => unsub?.());

    const assert = (): AparteConversationManager => {
        if (!manager) throw new Error('[useConversationManager] Not initialised. Call init(adapter) first.');
        return manager;
    };

    /**
     * Initialise with a storage adapter.
     *
     * `config` defaults to the global singleton. Pass the SAME config you gave
     * `<AparteChat config={…}>`: the controller resolves the config governing its
     * host element, so a manager registered on the global is invisible to a chat
     * with its own — persistence silently does nothing while the optimistic UI
     * keeps working.
     */
    const init = async (adapter: AparteStorageAdapter, config: AparteConfig = aparteGlobalConfig, options?: ConversationManagerOptions): Promise<void> => {
        const m = new AparteConversationManager(adapter, options);
        manager = m;
        // Called again, it replaces the manager: the one before is followed no more.
        unsub?.();
        unsub = m.subscribe((convs) => {
            conversations.value = [...convs];
            activeId.value = m.activeId;
        });
        // Before its list is read, which may take a while: a message sent meanwhile has its conversation.
        // Not in place of a manager that has read its own: what the chat shows is still there.
        const first = !config.getConversationManager()?.initialized;
        const reading = m.init();
        // A step later, for a `watchEffect` that calls this: it would follow all that the chat reads when it hears of it.
        await Promise.resolve();
        if (first && manager === m) config.setConversationManager(m);
        await reading;
        // Overtaken by a newer init while its store loaded: that one is the manager now.
        if (manager !== m) return;
        activeId.value = m.activeId;
        if (!first) config.setConversationManager(m);
    };

    return {
        conversations,
        activeConversations,
        archivedConversations,
        activeId,
        activeConversation,
        init,
        /** The core manager, once `init` has run (`null` before): for what this does not mirror. Read it as `cm.manager` after `init` — a destructured copy keeps the `null` it had, and it is not reactive. */
        get manager(): AparteConversationManager | null { return manager; },
        createNew: (title?: string) => assert().createNew(title),
        addMessage: (convId: string, message: AparteMessage) => assert().addMessage(convId, message),
        updateMessages: (convId: string, messages: AparteMessage[]) => assert().updateMessages(convId, messages),
        delete: (id: string) => assert().delete(id),
        archive: (id: string) => assert().archive(id),
        unarchive: (id: string) => assert().unarchive(id),
        pin: (id: string) => assert().pin(id),
        unpin: (id: string) => assert().unpin(id),
        updateTitle: (id: string, title: string) => assert().updateTitle(id, title),
    };
}
