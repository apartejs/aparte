/**
 * A database that keeps JSON (Postgres `jsonb`, MySQL `JSON`) gives the keys back in an order of its own: a copy that went through
 * one is still a copy.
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
/** What `jsonb` does: shorter keys first, then by byte. */
const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted)
    : value !== null && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)]))
        : value;
const saved = (store: ChatStore): AparteMessage[] => sorted(JSON.parse(JSON.stringify(store.getMessages()))) as AparteMessage[];

describe('the copy went through a database that keeps JSON', () => {
    it('the last one, then an older one: the words stay', () => {
        const store = chat();
        store.addSegment('r', { id: 's', type: 'text', content: 'one ' });
        const older = saved(store);
        store.appendToSegment('r', 's', 'two three');
        store.complete('r');
        store.adopt(saved(store));
        store.adopt(older);
        expect(words(store)).toBe('one two three');
    });
});

describe('a finished reply its owner empties to write it again', () => {
    const again = (extra: Partial<AparteMessage>): string => {
        const store = chat();
        store.appendText('r', 'one two');
        store.complete('r');
        const [u, r] = store.getMessages();
        store.adopt([u!, { ...r!, content: '', status: 'streaming', ...extra }]);
        store.setText('r', (store.getMessage('r')!.content ?? '') + 'other words');
        return words(store);
    };
    it('as it is spread (isStreaming stays false)', () => { expect(again({})).toBe('other words'); });
});
