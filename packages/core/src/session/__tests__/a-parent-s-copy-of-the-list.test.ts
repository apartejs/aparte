/**
 * The list a parent owns (a framework's state) is taken as its word — its order, what it edited, what it
 * removed — except for the reply a turn is writing here: a parent that keeps copies gives back that reply as
 * it stood a moment ago, and the words that came since were lost, on the screen and in the parent's own list.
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
    return (m.segments ?? []).map((s) => (s as { content?: string }).content ?? '').join('') || m.content;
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
        store.adopt([m('u'), m('r')]);
        expect(store.getMessages().map((x) => x.id)).toEqual(['u', 'r']);
    });
});
