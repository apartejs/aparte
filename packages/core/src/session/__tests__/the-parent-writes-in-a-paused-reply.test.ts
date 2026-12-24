// @vitest-environment node
/**
 * A reply waits on a call, and the app, which owns the list, writes in it: a note on the row that waits, or the result of one of
 * two calls. Nothing came since. It is the parent's word, as for any reply at rest.
 */
import { describe, expect, it } from 'vitest';
import { AparteLogicConfig } from '../../config/logic-config.js';
import type { AparteMessage } from '../../types/models.js';
import type { AparteToolCallSegment } from '../../types/segments.js';
import { ChatStore } from '../chat-store.js';

const call = (id: string, status: AparteToolCallSegment['status']): AparteToolCallSegment => ({ id: `tool-${id}`, type: 'tool_call', toolCall: { id, name: 'pay', input: {} }, status, deferred: { reason: 'approval', ticket: 'T' } }) as AparteToolCallSegment;
/** Written by a turn, then paused: the reply reads `completed`, its calls wait. */
function paused(...ids: string[]): ChatStore {
    const config = new AparteLogicConfig();
    const store = new ChatStore(() => config);
    store.append({ id: 'u', role: 'user', content: 'pay', timestamp: 1 });
    store.append({ id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'pending' });
    store.update('r', { status: 'streaming' });
    for (const id of ids) store.addSegment('r', call(id, 'awaiting-approval'));
    store.update('r', { status: 'completed' });
    return store;
}
const copied = (store: ChatStore): AparteMessage[] => structuredClone(store.getMessages());
const row = (store: ChatStore, id: string): Record<string, unknown> => store.getMessage('r')!.segments!.find((s) => s.id === `tool-${id}`) as unknown as Record<string, unknown>;

describe('a reply that waits, and nothing written in it since the parent’s copy', () => {
    it('a note the app puts on the row that waits stays', () => {
        const store = paused('c1');
        const [u, r] = copied(store);
        store.adopt([u!, { ...r!, segments: r!.segments!.map((s) => ({ ...s, meta: { app: { seenBy: 'Paul' } } })) }]);
        expect(row(store, 'c1')['meta']).toEqual({ app: { seenBy: 'Paul' } });
    });
    it('the end the app gives to one call stays, while the other waits', () => {
        const store = paused('c1', 'c2');
        const [u, r] = copied(store);
        store.adopt([u!, { ...r!, segments: r!.segments!.map((s) => (s.id === 'tool-c1' ? { ...s, status: 'resolved', result: 'paid by hand', deferred: undefined } as never : s)) }]);
        expect(row(store, 'c1')).toMatchObject({ status: 'resolved', result: 'paid by hand' });
    });
});
