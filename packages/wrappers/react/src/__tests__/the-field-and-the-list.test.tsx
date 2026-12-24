/**
 * The same through the list of conversations: a click on the row that is already open, and text put in the editor as typing does.
 * Then what still empties the field.
 */
import { useEffect } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { AparteConversationList } from '../generated/element-components';
import { useConversationManager } from '../hooks/useConversationManager';
import { slowBench } from './a-slow-store';
import { composerOf, pick, read, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

/** The page of the documentation: the list bound to the manager, and the chat beside it. */
async function documented() {
    const w = slowBench();
    w.put('c1', 'one', 'ONE');
    w.put('c2', 'two', 'TWO');
    undo.push(() => w.client.stop());
    const Page = () => {
        const manager = useConversationManager();
        useEffect(() => { void manager.init(w.manager.adapter, w.config); }, []);
        return <><AparteConversationList conversations={manager.activeConversations} active-id={manager.activeId ?? undefined} manage /><AparteChat config={w.config} /></>;
    };
    const { container } = render(<Page />);
    w.client.start();
    await wait(80);
    const row = (title: string) => [...container.querySelectorAll<HTMLElement>('.aparte-conv-item__select')].find((r) => r.textContent!.includes(title))!;
    const click = async (title: string) => { await act(async () => { row(title).click(); }); await wait(); };
    const type = async (text: string) => {
        const field = container.querySelector<HTMLElement>('aparte-composer [contenteditable]')!;
        await act(async () => {
            field.focus();
            field.textContent = text;
            field.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
        });
    };
    return { ...w, container, click, type };
}

describe('through the list of the documentation', () => {
    it('the row that is already open, clicked: what is typed stays', async () => {
        const p = await documented();
        await p.click('c1');
        expect(read(p.container)).toEqual(['one', 'ONE']);
        await p.type('three paragraphs');
        expect(composerOf(p.container).value).toBe('three paragraphs');
        await p.click('c1');
        expect({ shown: read(p.container), field: composerOf(p.container).value }).toEqual({ shown: ['one', 'ONE'], field: 'three paragraphs' });
    });

    it('another row: the field is emptied, as ever', async () => {
        const p = await documented();
        await p.click('c1');
        await p.type('for c1');
        await p.click('c2');
        expect({ shown: read(p.container), field: composerOf(p.container).value }).toEqual({ shown: ['two', 'TWO'], field: '' });
    });
});

describe('what the correction must not change', () => {
    it('an address nobody knows, a text typed in the empty chat, then another conversation: the field is emptied, as ever', async () => {
        const w = slowBench();
        w.put('c2', 'two', 'TWO');
        await w.open();
        undo.push(() => w.client.stop());
        const { container } = render(<AparteChat config={w.config} conversationId="gone" />);
        await wait();
        composerOf(container).setValue('typed in the empty chat');
        await pick('c2');
        expect({ shown: read(container), field: composerOf(container).value }).toEqual({ shown: ['two', 'TWO'], field: '' });
    });

    it('New chat: the field is emptied, as ever', async () => {
        const w = slowBench();
        w.put('c1', 'one', 'ONE');
        await w.open();
        undo.push(() => w.client.stop());
        const { container } = render(<AparteChat config={w.config} conversationId="c1" />);
        await wait();
        composerOf(container).setValue('for c1');
        await pick(null);
        expect({ shown: read(container), field: composerOf(container).value }).toEqual({ shown: [], field: '' });
    });
});
