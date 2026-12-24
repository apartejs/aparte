/**
 * The page is opened on the address of a conversation, its list still being read. Its messages cannot be read: the chat is home,
 * empty. The person begins another subject there, and picks another model: the chat does not leave under their hands.
 */
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { registerAllComponents } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { slowBench } from './a-slow-store';
import { composerOf, read } from './what-a-person-does';
import { noAct, putWhole, wait } from './a-page-that-holds-the-list';

registerAllComponents();
beforeAll(noAct);
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => { /* the store refuses: said, and not the matter here */ }); });
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); vi.restoreAllMocks(); });

it('what is typed goes to the model as a new subject', async () => {
    const w = slowBench({ split: true });
    putWhole(w, 'c1', 'one', 'ONE');
    w.client.start();
    undo.push(() => w.client.stop());
    const answer = w.hold('list');
    w.config.setConversationManager(w.manager);
    const ready = w.manager.init();
    w.refuse('full');
    const { container } = render(<AparteChat config={w.config} conversationId="c1" />);
    await wait();
    answer();
    await ready;
    await wait(60);
    expect(read(container)).toEqual([]);
    // Home. The network is back, the person types, and picks a model.
    w.refuse(null);
    composerOf(container).setValue('a new subject');
    w.config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    await wait(150);
    const shown = read(container);
    composerOf(container).submit();
    await vi.waitFor(() => expect(w.replies).toHaveLength(1));
    await wait(60);
    expect({ shown, asked: w.requests.at(-1)!.messages.map((m) => m.content), c1: w.kept('c1') }).toEqual({ shown: [], asked: ['a new subject'], c1: ['one', 'ONE'] });
});
