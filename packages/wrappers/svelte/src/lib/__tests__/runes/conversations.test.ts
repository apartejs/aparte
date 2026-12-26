import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import ConversationsHost from './ConversationsHost.svelte';
import ConversationsInEffectHost from './ConversationsInEffectHost.svelte';
import { flushSync } from 'svelte';
import { AparteConfig, type AparteConversation, type AparteStorageAdapter } from '@aparte/core';
import { AparteConversations } from '../../runes/conversations.svelte.js';

function memoryAdapter(): AparteStorageAdapter {
    const store = new Map<string, AparteConversation>();
    return {
        async loadAll() { return [...store.values()]; },
        async save(c) { store.set(c.id, c); },
        async delete(id) { store.delete(id); },
    };
}

describe('createConversations (Svelte 5)', () => {
    it('is disposed with the component that created it', async () => {
        let created: AparteConversations | undefined;
        const { unmount } = render(ConversationsHost, { props: { onCreated: (c: AparteConversations) => { created = c; } } });
        const config = new AparteConfig();
        await created!.init(memoryAdapter(), config);
        expect(config.getConversationManager()).toBe(created!.manager);
        const dispose = vi.spyOn(created!, 'dispose');
        unmount();
        expect(dispose).toHaveBeenCalledTimes(1);
    });
});

describe('AparteConversations (Svelte 5)', () => {
    it('exposes reactive conversations after init, and registers the manager on the config', async () => {
        const config = new AparteConfig();
        const conversations = new AparteConversations();
        await conversations.init(memoryAdapter(), config);
        expect(config.getConversationManager()).toBe(conversations.manager);

        const created = await conversations.createNew('First');
        flushSync();
        expect(conversations.conversations.map((c) => c.id)).toContain(created.id);
        expect(conversations.activeConversations.map((c) => c.title)).toContain('First');

        await conversations.archive(created.id);
        flushSync();
        expect(conversations.archivedConversations.map((c) => c.id)).toEqual([created.id]);
        conversations.dispose();
    });

    it('throws a clear error before init', () => {
        expect(() => new AparteConversations().createNew()).toThrow(/init\(adapter\)/);
    });
});

function slowAdapter(): { adapter: AparteStorageAdapter; release: () => void } {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    return { adapter: { async loadAll() { await gate; return []; }, async save() {}, async delete() {} }, release };
}

describe('AparteConversations.init, overtaken by a newer one', () => {
    it('registers nothing when it resolves after the newer init', async () => {
        const conversations = new AparteConversations();
        const config = new AparteConfig();
        const slow = slowAdapter();
        const first = conversations.init(slow.adapter, config);
        await conversations.init(memoryAdapter(), config);
        const newer = conversations.manager;
        // An active conversation in the newer store: the stale init must not write its own over it.
        await newer!.createNew('fresh');
        slow.release();
        await first;
        expect(config.getConversationManager()).toBe(newer);
        expect(conversations.manager).toBe(newer);
        expect(conversations.activeId).not.toBeNull();
        expect(conversations.activeId).toBe(newer!.activeId);
    });

    // The list may take a while: a first message sent meanwhile was in no conversation, and kept nowhere.
    it('gives the chat its manager before the list is read', async () => {
        const conversations = new AparteConversations();
        const config = new AparteConfig();
        const slow = slowAdapter();
        const reading = conversations.init(slow.adapter, config);
        expect(conversations.manager).not.toBeNull();
        expect(config.getConversationManager()).toBe(conversations.manager);
        slow.release();
        await reading;
        conversations.dispose();
    });

    // The one on the config still has the conversations on screen: they are opened, and saved, until the next list is there.
    it('leaves the chat the manager it has while another list is read, and for good if it is refused', async () => {
        const conversations = new AparteConversations();
        const config = new AparteConfig();
        await conversations.init(memoryAdapter(), config);
        const before = config.getConversationManager();
        const slow = slowAdapter();
        const reading = conversations.init(slow.adapter, config);
        expect(config.getConversationManager()).toBe(before);
        slow.release();
        await reading;
        const second = conversations.manager;
        expect(config.getConversationManager()).toBe(second);
        await expect(conversations.init({ ...slow.adapter, loadAll: async () => { throw new Error('refused'); } }, config)).rejects.toThrow('refused');
        expect(config.getConversationManager()).toBe(second);
        conversations.dispose();
    });

    it('called in an effect, runs once: what hears the config is no dependency of it', async () => {
        const ran: number[] = [];
        const { unmount } = render(ConversationsInEffectHost, { props: { config: new AparteConfig(), adapter: memoryAdapter(), ran } });
        flushSync();
        await new Promise((r) => setTimeout(r, 20));
        flushSync();
        expect(ran).toHaveLength(1);
        unmount();
    });
});

/** Two saved conversations: `a` started first and changed last, `b` started last and changed first. */
function twoConversations(): AparteStorageAdapter {
    const rows = [
        { id: 'a', title: 'A', createdAt: 1, updatedAt: 30, messages: [] },
        { id: 'b', title: 'B', createdAt: 2, updatedAt: 10, messages: [] },
    ] as unknown as AparteConversation[];
    return { async loadAll() { return rows; }, async save() {}, async delete() {} };
}

describe('AparteConversations (Svelte 5) with orderBy', () => {
    // Its lists sorted by the latest change again, whatever the manager was told.
    it('lists in the order the manager was given', async () => {
        const conversations = new AparteConversations();
        await conversations.init(twoConversations(), new AparteConfig(), { orderBy: 'created' });
        flushSync();
        expect(conversations.activeConversations.map((c) => c.id)).toEqual(['b', 'a']);
        conversations.dispose();
    });
});

describe('AparteConversations.init', () => {
    it('hands the manager its options', async () => {
        const conversations = new AparteConversations();
        await conversations.init(memoryAdapter(), new AparteConfig(), { titleProvider: () => 'Named' });
        const { id } = await conversations.createNew();
        await conversations.addMessage(id, { id: 'u1', role: 'user', content: 'hello there', timestamp: 1 });
        flushSync();
        expect(conversations.conversations[0]?.title).toBe('Named');
        conversations.dispose();
    });

    it('called again, follows the manager it replaced no more', async () => {
        const conversations = new AparteConversations();
        const config = new AparteConfig();
        await conversations.init(memoryAdapter(), config);
        const first = conversations.manager!;
        await conversations.init(memoryAdapter(), config);
        await first.createNew('stale');
        flushSync();
        expect(conversations.conversations).toHaveLength(0);
        conversations.dispose();
    });

    it('follows nothing once disposed', async () => {
        const conversations = new AparteConversations();
        await conversations.init(memoryAdapter(), new AparteConfig());
        conversations.dispose();
        await conversations.createNew('after');
        flushSync();
        expect(conversations.conversations).toHaveLength(0);
    });

    it('names the conversation shown, and gives back what was put away', async () => {
        // Taken out of the object, as an app of 1.x wrote it: the methods still know theirs.
        const conversations = new AparteConversations();
        const { init, createNew, archive, unarchive, pin, unpin, dispose } = conversations;
        await init(memoryAdapter(), new AparteConfig());
        const { id } = await createNew('First');
        flushSync();
        expect(conversations.activeConversation?.title).toBe('First');

        await archive(id);
        await unarchive(id);
        await pin(id);
        flushSync();
        expect(conversations.activeConversations.map((c) => [c.id, !!c.pinnedAt])).toEqual([[id, true]]);
        await unpin(id);
        flushSync();
        expect(conversations.activeConversations.map((c) => !!c.pinnedAt)).toEqual([false]);
        dispose();
    });
});
