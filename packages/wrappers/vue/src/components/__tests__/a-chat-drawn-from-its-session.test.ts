/** A chat drawn by hand from its session: a line for each message, and only the one that grows is drawn again. */
import { expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref } from 'vue';
import { createChatSession, type AparteMessage } from '@aparte/core';
import { useChatMessage, useSessionSnapshot } from '../../composables/useChatSession';
import { sessionBench } from './a-session-bench';

const said = (m?: AparteMessage): string => m ? (m.segments ?? []).map((s) => ('content' in s ? String(s.content) : '')).join('') || String(m.content) : '';

it('each line follows its message, the list says what the session does, and nothing listens once it is gone', async () => {
    const bench = sessionBench();
    const session = createChatSession({ config: bench.config });
    const drawn = { list: 0, lines: 0 };
    const Line = defineComponent({ props: { id: { type: String, required: true } }, setup(props) {
        const message = useChatMessage(session, () => props.id);
        return () => { drawn.lines += 1; return h('p', said(message.value)); };
    } });
    const pinned = ref(0);
    const page = mount(defineComponent({ setup() {
        const snapshot = useSessionSnapshot(session);
        return () => {
            drawn.list += 1;
            const { messageIds: ids, status } = snapshot.value;
            // The last line has one component for good, and another message to show.
            return h('div', [h('b', status), ...ids.map((id) => h(Line, { key: id, id })), ids.length ? h('i', h(Line, { key: 'pinned', id: ids[pinned.value]! })) : null]);
        };
    } }));
    expect(page.find('b').text()).toBe('idle');

    const turn = session.send('hello');
    await vi.waitFor(() => expect(bench.replies).toHaveLength(1));
    bench.replies[0]!.say('one ');
    await vi.waitFor(() => expect(page.findAll('div > p').map((p) => p.text())).toEqual(['hello', 'one']));
    const { list } = drawn;
    bench.replies[0]!.say('two');
    await vi.waitFor(() => expect(page.findAll('div > p')[1]!.text()).toBe('one two'));
    expect(drawn.list).toBe(list);
    expect(page.find('i').text()).toBe('hello');
    pinned.value = 1;
    await nextTick();
    expect(page.find('i').text()).toBe('one two');

    page.unmount();
    const { lines } = drawn;
    bench.replies[0]!.say(' three');
    bench.replies[0]!.end();
    await turn;
    expect(said(session.getMessages().at(-1))).toBe('one two three');
    expect(drawn.lines).toBe(lines);
});
