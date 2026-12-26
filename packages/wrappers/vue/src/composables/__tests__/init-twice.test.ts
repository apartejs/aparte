/**
 * The conversation helper's `init()`, called a second time, replaces the manager. It used to
 * leave its subscription on the first one, whose notifications went on writing the helper's
 * lists and `activeId`.
 */
import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, ref, watchEffect } from 'vue';
import { AparteConfig, type AparteConversation, type AparteConversationManager, type AparteStorageAdapter } from '@aparte/core';
import { useConversationManager } from '../useConversationManager.js';

function memoryAdapter(): AparteStorageAdapter {
    const store = new Map<string, AparteConversation>();
    return {
        async loadAll() { return [...store.values()]; },
        async save(c) { store.set(c.id, c); },
        async delete(id) { store.delete(id); },
    };
}

describe('useConversationManager().init, called twice', () => {
    it('leaves no subscription on the manager it replaced', async () => {
        const Probe = defineComponent({
            setup(_, { expose }) {
                const cm = useConversationManager();
                expose({ cm });
                return () => null;
            },
        });
        const wrapper = mount(Probe);
        const cm = (wrapper.vm as unknown as { cm: ReturnType<typeof useConversationManager> }).cm;
        const config = new AparteConfig();
        await cm.init(memoryAdapter(), config);
        const firstManager = cm.manager as AparteConversationManager;
        await cm.init(memoryAdapter(), config);
        // The first manager's notifications reach the composable no more.
        await firstManager.createNew('stale');
        expect(cm.conversations.value).toHaveLength(0);
        wrapper.unmount();
    });
});

function slowAdapter(): { adapter: AparteStorageAdapter; release: () => void } {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    return { adapter: { async loadAll() { await gate; return []; }, async save() {}, async delete() {} }, release };
}

describe('useConversationManager().init, overtaken by a newer one', () => {
    // A slow store answers the first init after the second: its manager was registered on the
    // config last, so the chat persisted into the store of the account the person had left.
    it('registers nothing when it resolves after the newer init', async () => {
        const Probe = defineComponent({ setup(_, { expose }) { const cm = useConversationManager(); expose({ cm }); return () => null; } });
        const wrapper = mount(Probe);
        const cm = (wrapper.vm as unknown as { cm: ReturnType<typeof useConversationManager> }).cm;
        const config = new AparteConfig();
        const slow = slowAdapter();
        const first = cm.init(slow.adapter, config);
        await cm.init(memoryAdapter(), config);
        const newer = cm.manager;
        // An active conversation in the newer store: the stale init must not write its own over it.
        await newer!.createNew('fresh');
        slow.release();
        await first;
        expect(config.getConversationManager()).toBe(newer);
        expect(cm.manager).toBe(newer);
        expect(cm.activeId.value).not.toBeNull();
        expect(cm.activeId.value).toBe(newer!.activeId);
        wrapper.unmount();
    });

    // The list may take a while: a first message sent meanwhile was in no conversation, and kept nowhere.
    it('gives the chat its manager before the list is read', async () => {
        const Probe = defineComponent({ setup(_, { expose }) { const cm = useConversationManager(); expose({ cm }); return () => null; } });
        const wrapper = mount(Probe);
        const cm = (wrapper.vm as unknown as { cm: ReturnType<typeof useConversationManager> }).cm;
        const config = new AparteConfig();
        const slow = slowAdapter();
        const reading = cm.init(slow.adapter, config);
        expect(cm.manager).not.toBeNull();
        await Promise.resolve();
        expect(config.getConversationManager()).toBe(cm.manager);
        slow.release();
        await reading;
        wrapper.unmount();
    });

    // The one on the config still has the conversations on screen: they are opened, and saved, until the next list is there.
    it('leaves the chat the manager it has while another list is read, and for good if it is refused', async () => {
        const Probe = defineComponent({ setup(_, { expose }) { const cm = useConversationManager(); expose({ cm }); return () => null; } });
        const wrapper = mount(Probe);
        const cm = (wrapper.vm as unknown as { cm: ReturnType<typeof useConversationManager> }).cm;
        const config = new AparteConfig();
        await cm.init(memoryAdapter(), config);
        const before = config.getConversationManager();
        const slow = slowAdapter();
        const reading = cm.init(slow.adapter, config);
        await Promise.resolve();
        expect(config.getConversationManager()).toBe(before);
        slow.release();
        await reading;
        const second = cm.manager;
        expect(config.getConversationManager()).toBe(second);
        await expect(cm.init({ ...slow.adapter, loadAll: async () => { throw new Error('refused'); } }, config)).rejects.toThrow('refused');
        expect(config.getConversationManager()).toBe(second);
        wrapper.unmount();
    });

    it('called in a watchEffect, runs once: what hears the config, the chat for one, is no dependency of it', async () => {
        const config = new AparteConfig();
        const tick = ref(0);
        const stop = config.subscribe(() => { tick.value++; });
        let ran = 0;
        const wrapper = mount(defineComponent({ setup() { const cm = useConversationManager(); watchEffect(() => { ran++; void cm.init(memoryAdapter(), config); }); return () => null; } }));
        await new Promise((r) => setTimeout(r, 20));
        config.setRequireModelSelection(true);
        await new Promise((r) => setTimeout(r, 20));
        expect(ran).toBe(1);
        stop();
        wrapper.unmount();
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

describe('useConversationManager() with orderBy', () => {
    // The helper sorted its own lists by the latest change again, whatever the manager was told.
    it('lists in the order the manager was given', async () => {
        const Probe = defineComponent({ setup(_, { expose }) { const cm = useConversationManager(); expose({ cm }); return () => null; } });
        const wrapper = mount(Probe);
        const cm = (wrapper.vm as unknown as { cm: ReturnType<typeof useConversationManager> }).cm;
        await cm.init(twoConversations(), new AparteConfig(), { orderBy: 'created' });
        expect(cm.activeConversations.value.map((c) => c.id)).toEqual(['b', 'a']);
        wrapper.unmount();
    });
});
