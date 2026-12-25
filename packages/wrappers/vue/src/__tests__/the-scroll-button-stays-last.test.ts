/**
 * The button that scrolls down is drawn by a component of the app, in a place core keeps after
 * the messages Vue draws. It stays the last child and the same one while they come and go, and
 * nothing of it is left once the chat has gone. React's suite of the same name says the same.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, h, ref } from 'vue';
import { aparteGlobalConfig, registerAllComponents, type AparteMessage } from '@aparte/core';
import { mountedRoles } from '@aparte/core/kit';
import AparteChat from '../components/AparteChat.vue';
import { defineKit } from '../kit';
import KitButton from './KitButton.vue';

registerAllComponents();
const thread = (n: number): AparteMessage[] => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', content: `Message ${i}`, timestamp: i }));
const settle = (ms = 20): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const viewport = (): Element => document.querySelector('aparte-chat-viewport')!;

const complaints: unknown[] = [];
beforeEach(() => {
    complaints.length = 0;
    for (const say of ['error', 'warn'] as const) vi.spyOn(console, say).mockImplementation((...args) => { complaints.push(args); });
    aparteGlobalConfig.setKit(defineKit({ contract: 1, name: 'vue', roles: { button: KitButton } }));
});
afterEach(() => { document.body.replaceChildren(); aparteGlobalConfig.setKit(null); vi.restoreAllMocks(); });

it('stays last, and the same, while the messages come and go; gone five times, it leaves nothing', { timeout: 30_000 }, async () => {
    for (let round = 0; round < 5; round++) {
        const messages = ref(thread(30));
        const app = createApp({ render: () => h(AparteChat, { messages: messages.value }) });
        const target = document.body.appendChild(document.createElement('div'));
        app.mount(target);
        await settle();
        const place = viewport().lastElementChild!;
        const drawn = place.querySelector('[data-kit]');
        expect(place.className).toContain('aparte-scroll-btn');
        expect(drawn?.textContent).toContain('Scroll to bottom');
        for (const count of [50, 0, 30]) {
            messages.value = thread(count);
            await settle();
            expect(viewport().querySelectorAll(':scope > aparte-chat-bubble')).toHaveLength(count);
            expect(viewport().lastElementChild).toBe(place);
            expect(place.querySelector('[data-kit]')).toBe(drawn);
        }
        app.unmount();
        target.remove();
        await settle(150);
        expect(mountedRoles().stray).toEqual([]);
    }
    expect(complaints).toEqual([]);
});
