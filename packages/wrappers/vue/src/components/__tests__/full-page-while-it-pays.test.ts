/**
 * The page of our docs, `useAparteClient()` beside `<AparteChat>`, twice: a panel, then a full page on the same conversation. The
 * person allowed a payment, which takes its time, and enlarges the panel. The full page asks about it: nobody saw it end.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, ref } from 'vue';
import { registerAllComponents, sessionOf } from '@aparte/core';
import AparteChat from '../AparteChat.vue';
import { useAparteClient } from '../../composables/useAparteClient';
import { slowBench } from './a-slow-store';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.innerHTML = ''; vi.restoreAllMocks(); });
const wait = (ms = 40): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

it.each([['a question open', 'pay'], ['a payment at work', 'slow']])('%s, and the panel is enlarged: the full page asks about it', async (_what, tool) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const w = slowBench(), ran: string[] = [];
    for (const name of ['pay', 'slow']) w.config.registerTool({ name, description: name, inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran.push(call.id); if (name === 'slow') await new Promise((r) => { setTimeout(r, 3000); }); return { toolCallId: call.id, content: 'paid' }; });
    await w.manager.init();
    w.config.setConversationManager(w.manager as never);
    const full = ref(false), id = ref<string | null>(null);
    const Page = defineComponent({
        props: { name: { type: String, required: true }, conversation: { type: String, default: null } },
        setup(props) { useAparteClient({ config: w.config }); return () => h(AparteChat, { id: props.name, config: w.config, conversationId: props.conversation, onConversationCreated: (made: string) => { id.value = made; } } as never); },
    });
    const app = mount(defineComponent({ setup: () => () => (full.value ? h(Page, { key: 'full', name: 'full', conversation: id.value } as never) : h(Page, { key: 'panel', name: 'panel' })) }), { attachTo: document.body });
    undo.push(() => app.unmount());
    await wait();
    const chat = (name: string): Element => document.getElementById(name)!;
    const asks = (name: string): string[] => sessionOf(chat(name))?.getSnapshot().waiting.map((x) => x.id) ?? [];
    const composer = chat('panel').querySelector('aparte-composer') as unknown as { setValue(v: string): void; submit(): void };
    composer.setValue('buy');
    composer.submit();
    await vi.waitFor(() => expect(w.replies).toHaveLength(1));
    w.replies[0]!.say('I pay. ');
    w.replies[0]!.tool('c1', tool);
    w.replies[0]!.end();
    await vi.waitFor(() => expect(asks('panel')).toEqual(['c1']));
    await wait();
    if (tool === 'slow') {
        void sessionOf(chat('panel'))!.answer('c1', { action: 'accept' });
        await vi.waitFor(() => expect(ran).toEqual(['c1']));
        await wait();
    }
    full.value = true;
    await wait(200);
    expect({ asked: asks('full') }).toEqual({ asked: ['c1'] });
});
