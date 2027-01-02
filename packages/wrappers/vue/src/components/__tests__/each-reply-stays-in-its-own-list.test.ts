/**
 * `v-model:messages="lists[id]"` writes in the conversation open when the event comes. A chat keyed by it that left
 * during a reply said its list once more, and the conversation just opened was given the messages of the one left.
 */
import { afterEach, expect, it } from 'vitest';
import { defineComponent, h, nextTick, reactive, ref } from 'vue';
import { mount } from '@vue/test-utils';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import AparteChat from '../AparteChat.vue';
import { said, slowBench } from './a-slow-store';

registerAllComponents();
const wait = (ms = 40): Promise<void> => new Promise((done) => { setTimeout(done, ms); });
const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0)) u(); });

it('the conversation opened during a reply keeps its own list, and the one left says it was cut once it is back', async () => {
    const w = slowBench();
    w.client.start();
    undo.push(() => w.client.stop());
    const id = ref('a');
    const lists = reactive<Record<string, AparteMessage[]>>({
        a: [{ id: 'a1', role: 'user', content: 'in a', timestamp: 1 }], b: [{ id: 'b1', role: 'user', content: 'in b', timestamp: 1 }],
    });
    const page = mount(defineComponent(() => () => h(AparteChat as never, {
        key: id.value, config: w.config, messages: lists[id.value], 'onUpdate:messages': (all: AparteMessage[]) => { lists[id.value] = all; },
    })), { attachTo: document.body });
    undo.push(() => page.unmount());
    await wait();
    const composer = document.querySelector('aparte-composer') as HTMLElement & { setValue(text: string): void; submit(): void };
    composer.setValue('q1');
    composer.submit();
    await wait();
    w.replies.at(-1)!.say('half');
    await wait();
    id.value = 'b';
    await nextTick();
    await wait();
    expect(lists['b']!.map((m) => m.id)).toEqual(['b1']);
    id.value = 'a';
    await nextTick();
    await wait();
    const reply = lists['a']!.at(-1)!;
    expect([lists['a']![0]!.id, said(reply), reply.status, reply.interrupted]).toEqual(['a1', 'half', 'completed', 'page']);
});
