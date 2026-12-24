// @vitest-environment jsdom
/**
 * A long conversation costs its length, not the square of it, and has no length at which it breaks.
 * What is counted here is work (writes prepared, elements searched), never milliseconds.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AparteConfig, AparteConversationManager, createChatSession, linkConversation } from '../../index.js';
import { ConversationKeeper } from '../../conversations/conversation-keeper.js';
import { closePages, page, asked, tick } from '../../conversations/__tests__/background/bench.js';
import { AparteMessageRepository, type ExportedMessageRepository } from '../message-repository.js';
import type { AparteMessage } from '../../types/models.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });

const message = (i: number): AparteMessage => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', content: `${i}`, timestamp: i + 1 });
const LONG = 20_000;

describe('the tree of a conversation of 20,000 messages', () => {
    const straight = (): AparteMessageRepository => {
        const tree = new AparteMessageRepository();
        for (let i = 0; i < LONG; i++) tree.addOrUpdateMessage(tree.headId, message(i));
        return tree;
    };

    it('is exported, which every save asks, and imported', () => {
        const exported = straight().export();
        expect(exported.messages).toHaveLength(LONG);
        const again = new AparteMessageRepository();
        again.import(exported);
        expect(again.headId).toBe(`m${LONG - 1}`);
        expect(again.getMessages()).toHaveLength(LONG);
    });

    it('goes to a version at its start, is moved, and is cut there', () => {
        const tree = straight();
        // Another first question: the whole of it hangs under one of the two versions.
        tree.addOrUpdateMessage(null, { ...message(0), id: 'other' });
        tree.switchToBranch('other');
        expect(tree.getMessages().map((m) => m.id)).toEqual(['other']);
        tree.switchToBranch('m0');
        expect(tree.headId).toBe(`m${LONG - 1}`);
        // Under another parent, each message is one step deeper.
        tree.addOrUpdateMessage('other', message(0));
        expect(tree.getMessage(`m${LONG - 1}`)!.index).toBe(LONG);
        tree.resetHead('m0');
        expect(tree.getAllMessages().map((m) => m.id)).toEqual(['other']);
    });

    it('is written in the order it always was: a parent, then each of its answers and all that follows it', () => {
        // The order of the recursive walk this replaced, on trees drawn at random.
        const recursive = (tree: ExportedMessageRepository): string[] => {
            const children = new Map<string | null, string[]>();
            for (const { message: m, parentId } of tree.messages) children.set(parentId, [...children.get(parentId) ?? [], m.id]);
            const walk = (id: string | null): string[] => (children.get(id) ?? []).flatMap((child) => [child, ...walk(child)]);
            return walk(null);
        };
        let seed = 7;
        const random = (n: number): number => (seed = (seed * 48_271) % 2_147_483_647) % n;
        for (let round = 0; round < 200; round++) {
            const tree = new AparteMessageRepository(), ids: string[] = [];
            for (let i = 0; i < 25; i++) {
                const parent = ids.length === 0 || random(8) === 0 ? null : ids[random(ids.length)]!;
                tree.addOrUpdateMessage(parent, message(i));
                ids.push(`m${i}`);
            }
            const out = tree.export();
            expect(out.messages.map((e) => e.message.id)).toEqual(recursive(out));
        }
    });
});

describe('a list given to what is kept is saved once', () => {
    it('to a session linked to a conversation', async () => {
        const saves = vi.fn(async () => {});
        const manager = new AparteConversationManager({ loadAll: async () => [{ id: 'c', title: 'c', createdAt: 1, updatedAt: 1, messages: [] }], save: saves, delete: async () => {} });
        const session = createChatSession({ config: new AparteConfig() });
        const link = linkConversation(session, manager, { id: 'c' });
        await link.ready;
        const written = vi.spyOn(ConversationKeeper.prototype, 'write');
        session.setMessages(Array.from({ length: 200 }, (_, i) => message(i)));
        await tick(5);
        expect(written).toHaveBeenCalledTimes(1);
        expect(manager.conversations[0]!.messages).toHaveLength(200);
        // One by one in the same breath, too.
        written.mockClear();
        for (let i = 200; i < 260; i++) session.append(message(i));
        await tick(5);
        expect(written).toHaveBeenCalledTimes(1);
        expect(manager.conversations[0]!.messages).toHaveLength(260);
        link.dispose();
        session.dispose();
    });

    it('to a chat of the page, message by message', async () => {
        const p = await page();
        const id = await asked(p, 'zero');
        const written = vi.spyOn(ConversationKeeper.prototype, 'write');
        for (let i = 0; i < 60; i++) p.viewport.appendMessage(message(i));
        await tick(5);
        expect(written).toHaveBeenCalledTimes(1);
        expect(p.saved(id)).toHaveLength(62);
    });
});
