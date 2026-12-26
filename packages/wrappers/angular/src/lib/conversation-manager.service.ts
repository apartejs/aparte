import { Injectable, OnDestroy, computed, signal, untracked } from '@angular/core';
import { aparteGlobalConfig, AparteConversationManager, type AparteConfig, type AparteConversation, type AparteStorageAdapter, type ConversationManagerOptions } from '@aparte/core';
import type { AparteMessage } from '@aparte/core';

/**
 * Signal-based wrapper around AparteConversationManager.
 *
 * Register a storage adapter before calling init():
 * ```ts
 * // app.config.ts
 * export const appConfig: ApplicationConfig = {
 *   providers: [
 *     {
 *       provide: CONVERSATION_ADAPTER,
 *       useValue: new IndexedDBAdapter('my-app-convs'),
 *     },
 *   ],
 * };
 * ```
 *
 * Then inject ConversationManagerService in any component or service.
 */
@Injectable({ providedIn: 'root' })
export class ConversationManagerService implements OnDestroy {
    private _manager: AparteConversationManager | null = null;
    private _unsubscribe: (() => void) | null = null;
    private readonly _byOrder = (a: AparteConversation, b: AparteConversation): number =>
        this._manager?.compare(a, b) ?? b.updatedAt - a.updatedAt;

    // ─── Signals ─────────────────────────────────────────────────────────────

    /** All conversations (active + archived). */
    readonly conversations = signal<AparteConversation[]>([]);

    /** Active conversations only, in the manager's order (`orderBy`): newest change first by default. */
    readonly activeConversations = computed(() =>
        this.conversations()
            .filter(c => !c.archivedAt)
            .sort(this._byOrder)
    );

    /** Archived conversations, in the manager's order (`orderBy`): newest change first by default. */
    readonly archivedConversations = computed(() =>
        this.conversations()
            .filter(c => !!c.archivedAt)
            .sort(this._byOrder)
    );

    /** Currently active conversation id. */
    readonly activeId = signal<string | null>(null);

    /** The active conversation object (null when no conv is selected). */
    readonly activeConversation = computed(() => {
        const id = this.activeId();
        if (!id) return null;
        return this.conversations().find(c => c.id === id) ?? null;
    });

    // ─── Lifecycle ───────────────────────────────────────────────────────────

    /**
     * Initialise the service with a storage adapter.
     * Call once in your root component or app initialiser.
     */
    async init(adapter: AparteStorageAdapter, config: AparteConfig = aparteGlobalConfig, options?: ConversationManagerOptions): Promise<void> {
        const manager = this._manager = new AparteConversationManager(adapter, options);
        // Called again, it replaces the manager: the one before is followed no more.
        this._unsubscribe?.();
        this._unsubscribe = manager.subscribe(convs => {
            this.conversations.set([...convs]);
            this.activeId.set(manager.activeId);
        });
        // Registered on the config the chat will resolve, so
        // AparteConversationController finds it without explicit DI plumbing.
        //
        // `config` defaults to the global singleton. Pass the SAME config you gave
        // `[config]` on `<aparte-chat>`: the controller resolves the config
        // governing its host element, so a manager on the global is invisible to a
        // chat with its own — persistence silently does nothing while the
        // optimistic UI keeps working.
        //
        // Before its list is read, which may take a while: a message sent meanwhile has its conversation.
        // Not in place of a manager that has read its own: what the chat shows is still there.
        const first = !config.getConversationManager()?.initialized;
        // Untracked: an effect that calls this would follow all that the chat reads when it hears of it.
        if (first) untracked(() => config.setConversationManager(manager));
        await manager.init();
        // Overtaken by a newer init while its store loaded: that one is the manager now.
        if (this._manager !== manager) return;
        this.activeId.set(manager.activeId);
        if (!first) config.setConversationManager(manager);
    }

    ngOnDestroy(): void {
        this._unsubscribe?.();
    }

    /** The core manager, once `init` has run (`null` before): for what this service does not mirror. */
    get manager(): AparteConversationManager | null {
        return this._manager;
    }

    // ─── Actions ─────────────────────────────────────────────────────────────

    /** Create a new empty conversation, make it active, return it. */
    async createNew(title?: string): Promise<AparteConversation> {
        this._assertInit();
        return this._manager!.createNew(title);
    }

    // Note: there is no `select()` / `clearActive()` here on purpose.
    // The active conversation is owned exclusively by AparteConversationController
    // (inside <aparte-chat>). To switch conversations, either bind
    // `[conversationId]` on <aparte-chat> or dispatch a window event:
    //   window.dispatchEvent(new CustomEvent('aparte-conversation-select', {
    //     detail: { id, targetId? },
    //   }));
    // The `activeId` signal here is read-only and stays in sync via subscribe().

    /** Append a message to a conversation and persist. */
    async addMessage(convId: string, msg: AparteMessage): Promise<void> {
        this._assertInit();
        return this._manager!.addMessage(convId, msg);
    }

    /**
     * Replace all messages for a conversation.
     * Call after branch navigation or AI response completion.
     */
    async updateMessages(convId: string, messages: AparteMessage[]): Promise<void> {
        this._assertInit();
        return this._manager!.updateMessages(convId, messages);
    }

    /** Permanently delete a conversation. */
    async delete(id: string): Promise<void> {
        this._assertInit();
        return this._manager!.delete(id);
    }

    /** Archive a conversation. */
    async archive(id: string): Promise<void> {
        this._assertInit();
        return this._manager!.archive(id);
    }

    /** Restore an archived conversation. */
    async unarchive(id: string): Promise<void> {
        this._assertInit();
        return this._manager!.unarchive(id);
    }

    /** Pin a conversation to the top of the list. */
    async pin(id: string): Promise<void> {
        this._assertInit();
        return this._manager!.pin(id);
    }

    /** Unpin a conversation. */
    async unpin(id: string): Promise<void> {
        this._assertInit();
        return this._manager!.unpin(id);
    }

    /** Rename a conversation. */
    async updateTitle(id: string, title: string): Promise<void> {
        this._assertInit();
        return this._manager!.updateTitle(id, title);
    }

    // ─── Private ─────────────────────────────────────────────────────────────

    private _assertInit(): void {
        if (!this._manager) {
            throw new Error(
                '[ConversationManagerService] Not initialised. Call init(adapter) before using the service.'
            );
        }
    }
}
