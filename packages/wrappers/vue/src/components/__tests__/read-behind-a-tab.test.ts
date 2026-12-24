/**
 * A conversation is opened, and the person goes to another tab of the app (`<KeepAlive>`) before its messages are there. They come
 * while the chat is out of the page. On return, the replies are drawn.
 */
import { afterEach, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, KeepAlive, nextTick, ref } from 'vue';
import { registerAllComponents } from '@aparte/core';
import AparteChat from '../AparteChat.vue';
import { slowBench } from './a-slow-store';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.innerHTML = ''; });
const wait = (ms = 40): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

it('a reply that came while the chat was behind a tab is drawn on return', async () => {
    const w = slowBench({ split: true });
    w.put('c1', 'one', 'ONE', 'two', 'TWO');
    await w.open();
    undo.push(() => w.client.stop());
    const answer = w.hold('full');
    const tab = ref('chat');
    const page = mount(defineComponent({
        setup: () => () => h(KeepAlive, null, { default: () => (tab.value === 'chat' ? h(AparteChat, { key: 'chat', config: w.config, conversationId: 'c1' }) : h('p', { key: 'other' }, 'other')) }),
    }), { attachTo: document.body });
    undo.push(() => page.unmount());
    await wait();
    tab.value = 'other';
    await nextTick();
    await wait();
    answer();
    await wait();
    tab.value = 'chat';
    await nextTick();
    await wait();
    const words = [...document.querySelectorAll('aparte-chat-bubble')].map((b) => b.querySelector('.aparte-message')?.textContent?.replace(/\s+/g, ' ') ?? '');
    expect(words).toHaveLength(4);
    expect(words[1]).toContain('ONE');
    expect(words[3]).toContain('TWO');
});
