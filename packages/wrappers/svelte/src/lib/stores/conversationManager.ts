import { writable, derived } from 'svelte/store';
import { onDestroy } from 'svelte';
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
 * Svelte-store wrapper around the core `AparteConversationManager`. The active
 * conversation is owned by the chat component's controller; switch by binding
 * `conversationId` on `<AparteChat>`. Call from a component's script. Svelte
 * equivalent of Angular's `ConversationManagerService`.
 *
 * For the Svelte 4 component. On Svelte 5, `createConversations()` from `@aparte/svelte/runes`
 * does the same with lists that are reactive state rather than stores.
 */
export function createConversationManager() {
    let manager: AparteConversationManager | null = null;
    let unsub: (() => void) | null = null;

    const conversations = writable<AparteConversation[]>([]);
    const activeId = writable<string | null>(null);
    // In the manager's own order (`orderBy`), most recent change first without one.
    const byOrder = (a: AparteConversation, b: AparteConversation): number =>
        manager?.compare(a, b) ?? b.updatedAt - a.updatedAt;
    const activeConversations = derived(conversations, ($c) =>
        $c.filter((c) => !c.archivedAt).sort(byOrder),
    );
    const archivedConversations = derived(conversations, ($c) =>
        $c.filter((c) => !!c.archivedAt).sort(byOrder),
    );
    const activeConversation = derived([conversations, activeId], ([$c, $id]) =>
        $id ? $c.find((c) => c.id === $id) ?? null : null,
    );

    onDestroy(() => unsub?.());

    const assert = (): AparteConversationManager => {
        if (!manager) throw new Error('[createConversationManager] Not initialised. Call init(adapter) first.');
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
    async function init(adapter: AparteStorageAdapter, config: AparteConfig = aparteGlobalConfig, options?: ConversationManagerOptions): Promise<void> {
        const m = new AparteConversationManager(adapter, options);
        manager = m;
        // Called again, it replaces the manager: the one before is followed no more.
        unsub?.();
        unsub = m.subscribe((convs) => {
            conversations.set([...convs]);
            activeId.set(m.activeId);
        });
        // Before its list is read, which may take a while: a message sent meanwhile has its conversation.
        // Not in place of a manager that has read its own: what the chat shows is still there.
        const first = !config.getConversationManager()?.initialized;
        if (first) config.setConversationManager(m);
        await m.init();
        // Overtaken by a newer init while its store loaded: that one is the manager now.
        if (manager !== m) return;
        activeId.set(m.activeId);
        if (!first) config.setConversationManager(m);
    }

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
