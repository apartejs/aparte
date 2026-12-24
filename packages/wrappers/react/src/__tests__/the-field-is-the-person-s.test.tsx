/**
 * What a person types stays in the field while they stay on the conversation, whatever is read from the store meanwhile: it is
 * emptied when they go to another conversation, and only then.
 */
import { afterEach, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { slowBench } from './a-slow-store';
import { composerOf, pick, read, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

it('the open conversation is clicked again in the list', async () => {
    const w = slowBench();
    w.put('c1', 'one', 'ONE');
    w.put('c2', 'two', 'TWO');
    await w.open();
    undo.push(() => w.client.stop());
    const { container } = render(<AparteChat config={w.config} conversationId="c1" />);
    await wait();
    composerOf(container).setValue('three paragraphs');
    await pick('c1');
    expect(composerOf(container).value).toBe('three paragraphs');
    // Going to another one empties it, as ever.
    await pick('c2');
    expect(composerOf(container).value).toBe('');
});

it('the page has just opened on a conversation, and the list is still being read', async () => {
    const w = slowBench();
    w.put('c1', 'one', 'ONE');
    const answer = w.hold('list'), ready = w.manager.init();
    w.config.setConversationManager(w.manager);
    w.client.start();
    undo.push(() => w.client.stop());
    const { container } = render(<AparteChat config={w.config} conversationId="c1" />);
    await wait();
    composerOf(container).setValue('three paragraphs');
    answer();
    await act(() => ready);
    await wait();
    expect(read(container)).toEqual(['one', 'ONE']);
    expect(composerOf(container).value).toBe('three paragraphs');
});

it('the open conversation is deleted, and the store takes its time', async () => {
    const w = slowBench();
    w.put('c1', 'one', 'ONE');
    await w.open();
    undo.push(() => w.client.stop());
    const { container } = render(<AparteChat config={w.config} conversationId="c1" />);
    await wait();
    const answer = w.hold('delete'), gone = w.manager.delete('c1');
    await wait();
    composerOf(container).setValue('three paragraphs');
    answer();
    await gone;
    await wait();
    expect(read(container)).toEqual([]);
    expect(composerOf(container).value).toBe('three paragraphs');
});
