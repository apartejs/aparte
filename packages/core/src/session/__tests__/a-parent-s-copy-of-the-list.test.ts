/**
 * The list a parent owns (a framework's state) is taken as its word — its order, what it edited, what it
 * removed — except for the reply a turn is writing here: a parent that keeps copies gives back that reply as
 * it stood a moment ago, and the words that came since were lost, on the screen and in the parent's own list.
 * R21 and R66 of the review of `next` on 2026-12-24.
 */
import { describe, expect, it, vi } from 'vitest';
import { AparteLogicConfig } from '../../config/logic-config.js';
import { AparteMessageRepository } from '../../runtime/message-repository.js';
import type { AparteMessage } from '../../types/models.js';
import { ChatStore } from '../chat-store.js';

const question: AparteMessage = { id: 'u', role: 'user', content: 'go on', timestamp: 1 };
const shell: AparteMessage = { id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'pending' };
const words = (store: ChatStore, id = 'r'): string => {
    const m = store.getMessage(id)!;
    return (m.segments ?? []).map((s) => (s as { content?: string }).content ?? '').join('') || (m.content ?? '');
};
function chat(): ChatStore {
    const config = new AparteLogicConfig();
    const store = new ChatStore(() => config);
    store.append(question);
    store.append(shell);
    return store;
}
/** What a parent that copies holds of it, from now on. */
const copied = (store: ChatStore): AparteMessage[] => structuredClone(store.getMessages());

describe('a turn writes a reply, and the parent gives back an older copy of the list', () => {
    it('nothing that came since is taken away', () => {
        const store = chat();
        const over = store.atWork({ stop() {} });
        store.update('r', { status: 'streaming' });
        store.addSegment('r', { id: 's', type: 'text', content: 'one ' });
        const before = copied(store);
        store.appendToSegment('r', 's', 'two ');
        store.adopt(before);
        store.appendToSegment('r', 's', 'three');
        expect(words(store)).toBe('one two three');
        // Nor a segment that opened since.
        const then = copied(store);
        store.addSegment('r', { id: 't', type: 'text', content: ', and four' });
        store.adopt(then);
        expect(words(store)).toBe('one two three, and four');
        store.complete('r');
        over();
        expect(words(store)).toBe('one two three, and four');
    });

    it('the rest of the list is still the parent\'s: what it edited, and what it removed', () => {
        const store = chat();
        const over = store.atWork({ stop() {} });
        store.update('r', { status: 'streaming' });
        store.appendText('r', 'one');
        const [u, r] = copied(store);
        store.appendText('r', ' two');
        store.adopt([{ ...u!, content: 'edited' }, r!]);
        expect(store.getMessage('u')!.content).toBe('edited');
        expect(words(store)).toBe('one two');
        store.adopt([{ ...u!, content: 'edited' }]);
        expect(store.getMessage('r')).toBeUndefined();
        over();
    });

    it('what the parent stamps on it is kept, and so is what came since', () => {
        const store = chat();
        const over = store.atWork({ stop() {} });
        store.update('r', { status: 'streaming' });
        store.appendText('r', 'one');
        const [u, r] = copied(store);
        store.appendText('r', ' two');
        store.adopt([u!, { ...r!, metadata: { seen: true } }]);
        expect(words(store)).toBe('one two');
        expect(store.getMessage('r')!.metadata).toEqual({ seen: true });
        over();
    });

    it('a list from before the reply takes it out; the copies that follow bring it back whole', () => {
        const store = chat();
        const over = store.atWork({ stop() {} });
        const before = [copied(store)[0]!];
        store.update('r', { status: 'streaming' });
        const shellOnly = copied(store);
        store.addSegment('r', { id: 's', type: 'text', content: 'one ' });
        store.appendToSegment('r', 's', 'two');
        const whole = copied(store);
        store.adopt(before);
        store.adopt(shellOnly);
        store.adopt(whole);
        expect(words(store)).toBe('one two');
        over();
    });

    it('a second reply the parent writes itself goes on, during the turn of the first', () => {
        const store = chat();
        const over = store.atWork({ stop() {} });
        store.update('r', { status: 'streaming' });
        const list = copied(store);
        for (const content of ['alpha', 'alpha beta']) store.adopt([...list, { id: 'p', role: 'assistant', content, timestamp: 3, isStreaming: true }]);
        expect(words(store, 'p')).toBe('alpha beta');
        over();
    });

    it('a copy made during the reply and given back after its end is refused; what the parent cuts then is its word', () => {
        const store = chat();
        const over = store.atWork({ stop() {} });
        store.update('r', { status: 'streaming' });
        store.appendText('r', 'one ');
        const late = copied(store);
        store.appendText('r', 'LAST');
        store.complete('r');
        over();
        store.adopt(late);
        expect(words(store)).toBe('one LAST');
        expect(store.getMessage('r')!.isStreaming).toBe(false);
        const [u, r] = copied(store);
        store.adopt([u!, { ...r!, content: 'one' }]);
        expect(words(store)).toBe('one');
    });

    it('written here with no turn (an app that calls the chat itself): what came since stays too', () => {
        const store = chat();
        store.update('r', { status: 'streaming' });
        store.appendText('r', 'one ');
        const before = copied(store);
        store.appendText('r', 'two ');
        store.adopt(before);
        store.appendText('r', 'three');
        expect(words(store)).toBe('one two three');
    });

    it('once the reply is over, the parent may write in it', () => {
        const store = chat();
        const over = store.atWork({ stop() {} });
        store.update('r', { status: 'streaming' });
        store.appendText('r', 'one');
        store.complete('r');
        over();
        const [u, r] = copied(store);
        store.adopt([u!, { ...r!, content: 'one, corrected' }]);
        expect(words(store)).toBe('one, corrected');
    });

    it('a reply no turn writes here is the parent\'s from its first word: an app\'s own loop writes in its state', () => {
        const store = chat();
        const [u, r] = copied(store);
        for (const content of ['one', 'one two', 'one two three']) store.adopt([u!, { ...r!, content, isStreaming: true }]);
        expect(words(store)).toBe('one two three');
    });
});

describe('a list read again', () => {
    const list = (n: number): AparteMessage[] => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', content: `${i}`, timestamp: i + 1 }));

    it('looks for the end of the path once, however long it is', () => {
        const config = new AparteLogicConfig();
        const store = new ChatStore(() => config);
        store.adopt(list(400));
        const looked = vi.spyOn(AparteMessageRepository.prototype, 'switchToBranch');
        store.adopt(list(400));
        expect(looked.mock.calls.length).toBeLessThanOrEqual(1);
        expect(store.headId).toBe('m399');
        expect(store.getMessages().map((m) => m.id)).toEqual(list(400).map((m) => m.id));
        looked.mockRestore();
    });

    it('that names a message twice is read to its end', () => {
        const store = chat();
        const [u, r] = copied(store);
        store.adopt([u!, r!, u!]);
        expect(store.getAllMessages()).toHaveLength(2);
        expect(store.exportTree().messages).toHaveLength(2);
    });

    it('follows the versions the list names, at each step', () => {
        const store = chat();
        store.complete('r');
        // Two answers, each with what followed it.
        store.append({ id: 'u2', role: 'user', content: 'and then', timestamp: 3 });
        store.addSiblingOf('r', { id: 'r-bis', role: 'assistant', content: 'other', timestamp: 4 });
        store.append({ id: 'u2-bis', role: 'user', content: 'and then, elsewhere', timestamp: 5 });
        const m = (id: string): AparteMessage => ({ ...store.getMessage(id)! });
        store.adopt([m('u'), m('r'), m('u2')]);
        expect(store.getMessages().map((x) => x.id)).toEqual(['u', 'r', 'u2']);
        // And the tree remembers it: going back to the question goes to that version's end.
        store.switchTo('u');
        expect(store.headId).toBe('u2');
        store.adopt([m('u'), m('r')]);
        expect(store.getMessages().map((x) => x.id)).toEqual(['u', 'r']);
    });
});
