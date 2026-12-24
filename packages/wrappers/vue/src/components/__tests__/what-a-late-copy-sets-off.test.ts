/** A parent that answers every report with a list of its own: a late copy, or a list it trims, sends the two round in no loop. */
import { afterEach, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, shallowRef } from 'vue';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import AparteChat from '../AparteChat.vue';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.innerHTML = ''; });
const wait = (ms = 40): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
type Api = { appendMessage(m: object): void; addSegment(s: object): void; appendToSegment(id: string, c: string): void; updateMessage(id: string, u: object): void; getMessages(): AparteMessage[] };

async function chat(answer: (next: AparteMessage[], set: (l: AparteMessage[]) => void) => void) {
    const list = shallowRef<AparteMessage[]>([]);
    const api = shallowRef<Api | null>(null);
    let reports = 0;
    const page = mount(defineComponent({
        setup: () => () => h(AparteChat, { ref: api as never, messages: list.value, onMessagesChange: (next: AparteMessage[]) => { reports += 1; if (reports < 3000) answer(next, (l) => { list.value = l; }); } } as never),
    }), { attachTo: document.body });
    undo.push(() => page.unmount());
    await wait();
    const c = api.value!;
    c.appendMessage({ id: 'u', role: 'user', content: 'go on', timestamp: 1 });
    c.appendMessage({ id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'streaming' });
    await wait();
    c.addSegment({ id: 's', type: 'text', content: 'one ' });
    await wait();
    return { c, count: () => reports, reads: () => ({
        screen: document.querySelector('aparte-chat-bubble[message-id="r"] .aparte-segments')!.textContent!.trim(),
        app: (c.getMessages().find((m) => m.id === 'r')!.segments ?? []).map((s) => (s as { content?: string }).content).join('').trim(),
    }) };
}

it('a late copy, during the reply: nothing goes back', async () => {
    const answers: (() => void)[] = [];
    const t = await chat((next, set) => { const saved = structuredClone(next.map((m) => ({ ...m }))); answers.push(() => set(saved)); });
    const early = answers.at(-1)!;
    t.c.appendToSegment('s', 'two three');
    await wait();
    early();
    await nextTick();
    await wait();
    expect(t.reads()).toEqual({ screen: 'one two three', app: 'one two three' });
});
it('a parent that trims what it is given: the reports stop once the words do', async () => {
    const t = await chat((next, set) => { set(next.map((m) => ({ ...m, segments: m.segments?.map((s) => (s.type === 'text' ? { ...s, content: s.content.trimEnd() } : s)) } as AparteMessage))); });
    await wait(300);
    expect(t.count()).toBeLessThan(20);
});
