/**
 * A conversation's writes reach the store in the order they were made.
 *
 * Each save is the whole record, so whichever lands last is what a reload reads. The manager
 * handed every write to the adapter at once, and a store that answers out of order — a server
 * behind HTTP — kept the one that landed last: a save made while a reply streamed could land
 * after the one made when it ended, and the finished reply came back cut and marked
 * interrupted. A delete could land before a save still on its way, which brought the
 * conversation back.
 */
import { describe, it, expect } from 'vitest';
import { AparteConversationManager } from '../conversation-manager.js';
import type { AparteConversation } from '../types.js';
import type { AparteMessage } from '../../types/index.js';

const reply = (content: string): AparteMessage => ({ id: 'r1', role: 'assistant', content, timestamp: 1 });
const settle = () => new Promise((r) => setTimeout(r, 0));

/** A store that answers when told to, newest request first — as a server may. */
function slowStore() {
    const rows = new Map<string, AparteConversation>();
    const waiting: Array<() => void> = [];
    const adapter = {
        loadAll: async (): Promise<AparteConversation[]> => [{ id: 'c', title: 'c', createdAt: 1, updatedAt: 1, messages: [] }],
        save: (c: AparteConversation) => new Promise<void>((done) => {
            const copy = structuredClone(c);
            waiting.push(() => { rows.set(copy.id, copy); done(); });
        }),
        delete: async (id: string) => { rows.delete(id); },
    };
    const answerNewestFirst = async () => {
        await settle();
        while (waiting.length) {
            waiting.pop()!();
            await settle();
        }
    };
    return { rows, adapter, answerNewestFirst };
}

describe("a conversation's writes", () => {
    it('land in the order they were made, whatever order the store answers in', async () => {
        const { rows, adapter, answerNewestFirst } = slowStore();
        const manager = new AparteConversationManager(adapter);
        await manager.init();

        const midReply = manager.updateMessages('c', [reply('Once upon')]);
        const atTheEnd = manager.updateMessages('c', [reply('Once upon a time, the end.')]);
        await answerNewestFirst();
        await Promise.all([midReply, atTheEnd]);

        expect(rows.get('c')?.messages[0]?.content).toBe('Once upon a time, the end.');
    });

    it('and a delete is not undone by a save still on its way', async () => {
        const { rows, adapter, answerNewestFirst } = slowStore();
        const manager = new AparteConversationManager(adapter);
        await manager.init();

        const save = manager.updateMessages('c', [reply('Once upon')]);
        await settle();
        const gone = manager.delete('c');
        await answerNewestFirst();
        await Promise.all([save, gone]);

        expect(rows.has('c')).toBe(false);
    });
});
