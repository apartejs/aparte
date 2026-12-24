/**
 * A parent that keeps copies hands back every one of them, the last one too. Once that one is in, an older one that lands after it
 * (two answers of a server that cross) takes nothing away; what the parent itself writes does.
 */
import { describe, expect, it } from 'vitest';
import { AparteLogicConfig } from '../../config/logic-config.js';
import type { AparteMessage } from '../../types/models.js';
import { ChatStore } from '../chat-store.js';

const words = (store: ChatStore): string => {
    const m = store.getMessage('r')!;
    return (m.segments ?? []).map((s) => (s as { content?: string }).content ?? '').join('') || (m.content ?? '');
};
function chat(): ChatStore {
    const config = new AparteLogicConfig();
    const store = new ChatStore(() => config);
    store.append({ id: 'u', role: 'user', content: 'go on', timestamp: 1 });
    store.append({ id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'pending' });
    store.update('r', { status: 'streaming' });
    return store;
}
const copied = (store: ChatStore): AparteMessage[] => structuredClone(store.getMessages());

describe('an older copy that lands after the last one', () => {
    it('after the end: the words of the reply stay', () => {
        const store = chat();
        store.addSegment('r', { id: 's', type: 'text', content: 'one ' });
        const older = copied(store);
        store.appendToSegment('r', 's', 'two three');
        store.complete('r');
        const last = copied(store);
        store.adopt(last);
        store.adopt(older);
        expect(words(store)).toBe('one two three');
        expect(store.getMessage('r')!.status).toBe('completed');
    });
    it('during the reply: the same', () => {
        const store = chat();
        store.appendText('r', 'one ');
        const older = copied(store);
        store.appendText('r', 'two ');
        store.adopt(copied(store));
        store.adopt(older);
        store.appendText('r', 'three');
        expect(words(store)).toBe('one two three');
    });
    it('a parent that cuts a finished reply is taken at its word', () => {
        const store = chat();
        store.appendText('r', 'one two');
        store.complete('r');
        const [u, r] = copied(store);
        store.adopt([u!, { ...r!, content: 'one' }]);
        expect(words(store)).toBe('one');
    });
    it('and so is one that begins it again, in place, once it is over', () => {
        const store = chat();
        store.appendText('r', 'one two');
        store.complete('r');
        const [u, r] = store.getMessages();
        store.adopt([u!, { ...r!, content: '', status: 'streaming' }]);
        expect(words(store)).toBe('');
        store.adopt([u!, { ...r!, content: 'other words', status: 'streaming' }]);
        expect(words(store)).toBe('other words');
    });
});
