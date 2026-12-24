/**
 * A chat kept in no conversation (no manager), hidden by React (`<Activity>`) during a reply, then shown again. The reply was cut as
 * it left: nothing is being written any more.
 */
import { Activity, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteChatImperativeApi } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { slowBench } from './a-slow-store';
import { composerOf, read, send, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

async function comesBack() {
    const [w, other] = [slowBench(), slowBench()];
    for (const one of [w, other]) { one.client.start(); undo.push(() => one.client.stop()); }
    w.config.setBubbleActions({ retry: true, edit: true } as never);
    let show!: (on: boolean) => void, give!: (config: typeof w.config) => void;
    const chat = { current: null as AparteChatImperativeApi | null };
    const App = () => {
        const [on, set] = useState(true);
        const [config, setConfig] = useState(w.config);
        show = set;
        give = setConfig;
        return <Activity mode={on ? 'visible' : 'hidden'}><AparteChat ref={chat} config={config} /></Activity>;
    };
    const { container } = render(<App />);
    await wait();
    (await send(w, container, 'q1')).say('half');
    await wait();
    act(() => show(false));
    await wait();
    act(() => show(true));
    await wait();
    expect(read(container)).toEqual(['q1', 'half']);
    return { w, other, container, chat, give };
}
const off = (chat: ParentNode, label: string): boolean => {
    const button = [...chat.querySelectorAll<HTMLButtonElement>('aparte-chat-bubble button')].find((b) => b.getAttribute('aria-label') === label)!;
    return button.disabled || button.getAttribute('aria-disabled') === 'true';
};

describe.runIf(typeof Activity !== 'undefined')('a reply cut as the chat was hidden', () => {
    it('can be asked again, and its question changed', async () => {
        const { chat, container } = await comesBack();
        expect({ writes: chat.current!.isStreaming(), retry: off(container, 'Retry'), edit: off(container, 'Edit message') })
            .toEqual({ writes: false, retry: false, edit: false });
    });

    it('holds no other config back: the next message goes to the model of the one given since', async () => {
        const { w, other, container, give } = await comesBack();
        act(() => give(other.config));
        await wait();
        composerOf(container).setValue('q2');
        composerOf(container).submit();
        await vi.waitFor(() => expect(w.replies.length + other.replies.length).toBe(2));
        expect({ before: w.replies.length, since: other.replies.length }).toEqual({ before: 1, since: 1 });
    });
});
