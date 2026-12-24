/**
 * `<KeepAlive>` takes a chat out of the page to put it back: what it was asking is still asked, its reply
 * goes on, and its composer knows where things are when the person comes back.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, KeepAlive, nextTick, ref } from 'vue';
import { AparteClient, registerAllComponents } from '@aparte/core';
import AparteChat from '../AparteChat.vue';
import { said, sessionBench, type Reply } from './a-session-bench';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); });
const wait = (ms = 40): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
type Composer = HTMLElement & { value: string; setValue(v: string): void; submit(): void };
const composerOf = (chat: ParentNode) => chat.querySelector<Composer>('aparte-composer')!;
const button = (chat: ParentNode) => chat.querySelector('aparte-composer-send button')?.getAttribute('aria-label');

async function tabs() {
    const w = sessionBench();
    await w.manager.init();
    w.config.setConversationManager(w.manager);
    const client = new AparteClient({ config: w.config });
    client.start();
    const tab = ref('a');
    const page = mount(defineComponent({
        setup: () => () => h(KeepAlive, null, { default: () => h(AparteChat, { key: tab.value, id: `chat-${tab.value}`, config: w.config }) }),
    }), { attachTo: document.body });
    await wait();
    undo.push(() => client.stop(), () => { if (page.exists()) page.unmount(); });
    const chat = document.querySelector<HTMLElement>('#chat-a')!;
    const send = async (at: ParentNode, text: string): Promise<Reply> => {
        const n = w.replies.length;
        composerOf(at).setValue(text);
        composerOf(at).submit();
        await vi.waitFor(() => expect(w.replies).toHaveLength(n + 1));
        return w.replies.at(-1)!;
    };
    return { ...w, page, chat, send, go: async (to: string) => { tab.value = to; await nextTick(); await wait(); } };
}
const approve = () => [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith('Approve'));

it('a reply that ends behind the tab: back on it, Enter sends', async () => {
    const t = await tabs();
    const reply = await t.send(t.chat, 'q1');
    reply.say('half');
    await wait();
    await t.go('b');
    reply.say(' whole');
    reply.end();
    await wait();
    await t.go('a');
    expect(button(t.chat)).toBe('Send');
    (await t.send(t.chat, 'q2')).end();
    await wait();
    expect(t.manager.conversations[0]!.messages.slice(0, 3).map(said)).toEqual(['q1', 'half whole', 'q2']);
});

it('an approval that waits is asked again on return, and the tool runs once it is given', async () => {
    const t = await tabs();
    const ran: string[] = [];
    t.config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; });
    const reply = await t.send(t.chat, 'buy');
    reply.tool('c1');
    reply.end();
    await vi.waitFor(() => expect(approve()).toBeDefined());
    await t.go('b');
    expect(approve()).toBeUndefined();
    await t.go('a');
    expect(approve()).toBeDefined();
    expect(t.chat.textContent).not.toContain('Stopped');
    approve()!.click();
    await vi.waitFor(() => expect(ran).toEqual(['c1']));
    // Gone for good with a question open: it ends, and nothing runs.
    await vi.waitFor(() => expect(t.replies).toHaveLength(2));
    t.replies[1]!.tool('c2');
    t.replies[1]!.end();
    await vi.waitFor(() => expect(approve()).toBeDefined());
    await t.go('b');
    t.page.unmount();
    await wait();
    expect(ran).toEqual(['c1']);
});

it('a message sent in another chat does not cut the reply behind the tab', async () => {
    const t = await tabs();
    const reply = await t.send(t.chat, 'q1');
    reply.say('half');
    await wait();
    await t.go('b');
    const other = await t.send(document.querySelector('#chat-b')!, 'q2');
    await wait();
    expect(reply.cut).toBe(false);
    reply.end();
    other.end();
    await wait();
});

it('an approval that comes up behind the tab is asked on return', async () => {
    const t = await tabs();
    const ran: string[] = [];
    t.config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; });
    const reply = await t.send(t.chat, 'buy');
    reply.say('one moment');
    await wait();
    await t.go('b');
    reply.tool('c1');
    reply.end();
    await wait();
    expect(ran).toEqual([]);
    await t.go('a');
    expect(approve()).toBeDefined();
    approve()!.click();
    await vi.waitFor(() => expect(ran).toEqual(['c1']));
});

it('what waits its turn leaves once the person is back, and what was typed is still in the field', async () => {
    const t = await tabs();
    t.config.setQueueWhileStreaming(true);
    const reply = await t.send(t.chat, 'q1');
    reply.say('r1');
    await wait();
    const composer = composerOf(t.chat) as Composer & { queue(): void };
    composer.setValue('q2');
    composer.queue();
    composer.setValue('not sent yet');
    await t.go('b');
    reply.end();
    await wait();
    expect(t.replies).toHaveLength(1);
    await t.go('a');
    await vi.waitFor(() => expect(t.replies).toHaveLength(2));
    expect(composer.value).toBe('not sent yet');
    t.replies[1]!.end();
    await wait();
});
