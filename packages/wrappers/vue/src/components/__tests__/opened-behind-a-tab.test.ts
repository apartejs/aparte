/**
 * A chat kept behind a tab (`<KeepAlive>`), and a conversation opened for it meanwhile, picked in the list of another tab, or a link
 * the app follows. Back on the chat, all of it is there: what every reply says, its versions, the files that were sent.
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

const text = (id: string, content: string) => ({ id, type: 'text', content });
const row = {
    id: 'c1', title: 'c1', createdAt: 1, updatedAt: 1, messages: [] as object[],
    tree: { headId: 'a3', messages: [
        { parentId: null, message: { id: 'u1', role: 'user', content: 'one', timestamp: 1, attachments: [{ id: 'f', name: 'notes.pdf', type: 'application/pdf', url: 'https://a.example/n.pdf' }] } },
        { parentId: 'u1', message: { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [text('s1', 'first try')] } },
        { parentId: 'u1', message: { id: 'a2', role: 'assistant', content: '', timestamp: 3, status: 'completed', segments: [text('s2', 'ONE')] } },
        { parentId: 'a2', message: { id: 'u2', role: 'user', content: 'two', timestamp: 4 } },
        { parentId: 'u2', message: { id: 'a3', role: 'assistant', content: '', timestamp: 5, status: 'completed', segments: [text('s3', 'TWO')] } },
    ] },
};
row.messages = ['u1', 'a2', 'u2', 'a3'].map((id) => row.tree.messages.find((n) => n.message.id === id)!.message);

const seen = (chat: ParentNode) => [...chat.querySelectorAll('aparte-chat-bubble')].map((b) => {
    const picker = b.querySelector<HTMLElement>('.aparte-branch-picker');
    return [
        b.querySelector('.aparte-message')!.hasAttribute('data-empty') ? '(nothing)' : [...b.querySelectorAll('.aparte-segments, .aparte-content')].map((e) => e.textContent?.trim()).join(''),
        ...[...b.querySelectorAll('.aparte-thumb__name')].map((e) => `file ${e.textContent}`),
        ...(picker && !picker.hidden ? [picker.querySelector('.aparte-branch-label')!.textContent!.replace(/\s/g, '')] : []),
    ].join(' | ');
});

for (const behind of [false, true]) it(`a conversation picked ${behind ? 'while the chat is behind another tab' : 'on the chat itself'}`, async () => {
    const w = slowBench();
    w.disk.set('c1', JSON.stringify(row));
    await w.open();
    undo.push(() => w.client.stop());
    const tab = ref('chat');
    const page = mount(defineComponent({
        setup: () => () => h(KeepAlive, null, { default: () => (tab.value === 'chat' ? h(AparteChat, { key: 'chat', id: 'the-chat', config: w.config }) : h('p', { key: 'history' }, 'history')) }),
    }), { attachTo: document.body });
    undo.push(() => page.unmount());
    await wait();
    const chat = document.querySelector<HTMLElement>('#the-chat')!;
    if (behind) { tab.value = 'history'; await nextTick(); await wait(); }
    window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id: 'c1' } }));
    await wait();
    if (behind) { tab.value = 'chat'; await nextTick(); await wait(); }
    const back = seen(chat);
    // The person clicks on it again, to see it: it is the open one.
    window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id: 'c1' } }));
    await wait();
    const whole = ['one | file notes.pdf', 'ONE | 2/2', 'two', 'TWO'];
    expect({ back, clickedAgain: seen(chat) }).toEqual({ back: whole, clickedAgain: whole });
});
