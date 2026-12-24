// @vitest-environment node
/** "Continue" under a reply that failed after its tools worked: the next step, whole, and only once. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AparteLogicConfig } from '../../config/logic-config.js';
import { Disk, openPage } from '../../conversations/__tests__/saved-pages.js';
import type { AparteStreamEvent } from '../../types/chat.js';
import { chat, open, says, settle, type Turn } from './a-chat-in-node.js';

afterEach(() => { vi.restoreAllMocks(); });
const use = (id: string, name: string): AparteStreamEvent => ({ type: 'tool_use', id, name, input: {} }) as AparteStreamEvent;
const down: Turn = () => { throw new TypeError('Failed to fetch'); };
const tools = (config: AparteLogicConfig, page: { ran: string[] }): void => {
    for (const name of ['prepare', 'pay']) config.registerTool({ name, description: name, inputSchema: { type: 'object', properties: {} } }, async (call) => { page.ran.push(name); return { toolCallId: call.id, content: `${name} ok` }; });
};

it('the step that failed is asked again whole: what it had begun to say is neither sent nor said twice', async () => {
    const cut = open();
    const config = new AparteLogicConfig();
    tools(config, { ran: [] });
    const { session, requests } = chat([[says('First.'), use('a', 'prepare')], cut.turn, [says('The parser is fixed.')]], { maxRetries: 0 }, config);
    const turn = session.send('go');
    await settle(20);
    cut.say('The par');
    await settle(5);
    cut.fail(new TypeError('Failed to fetch'));
    await turn;
    const { id } = session.getMessages().at(-1)!;
    await session.continue(id);
    expect(requests[2]!.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool']);
    expect(session.getMessages().at(-1)!.segments!.map((s) => (s as { content?: string }).content ?? s.type)).toEqual(['First.', 'tool_call', 'The parser is fixed.']);
});

describe('two pages on the same saved conversation', () => {
    /** Each has the failed reply on screen, with Continue under it. */
    async function both(b: Turn[], c: Turn[]) {
        const disk = new Disk();
        const first = await openPage(disk, [[use('a', 'prepare')], down], { tools, maxRetries: 0 });
        await first.session.send('go');
        await first.link.save();
        await settle(20);
        first.close();
        const id = first.session.getSnapshot().conversationId!;
        const pages = [await openPage(disk, b, { tools, link: { id } }), await openPage(disk, c, { tools, link: { id } })] as const;
        await settle(30);
        const last = pages[0].session.getMessages().at(-1)!.id;
        expect(pages.map((p) => p.session.can(last).continue)).toEqual([true, true]);
        return { pages, last };
    }
    const pays: Turn[] = [[use('b', 'pay')], [says('Paid.')]];

    it('one went on: the other does not do the step again, and shows what was done', async () => {
        const { pages: [b, c], last } = await both(pays, pays);
        await b.session.continue(last);
        await b.link.save();
        await settle(30);
        await c.session.continue(last);
        await settle(30);
        expect([...b.ran, ...c.ran]).toEqual(['pay']);
        expect(c.requests).toHaveLength(0);
        expect(JSON.stringify(c.session.getMessages().at(-1)!.segments)).toContain('Paid.');
    });

    it('one is going on: the other waits for nothing, and does nothing', async () => {
        const slow = open();
        const { pages: [b, c], last } = await both([slow.turn], pays);
        const going = b.session.continue(last);
        await settle(20);
        await c.session.continue(last);
        expect(c.requests).toHaveLength(0);
        slow.say('Done.');
        slow.end();
        await going;
        expect(b.session.getMessages().at(-1)!.status).toBe('completed');
    });

    it('one wrote a message after it: the other does not go on from there', async () => {
        const { pages: [b, c], last } = await both([[says('Noted.')]], pays);
        await b.session.send('leave it');
        await b.link.save();
        await settle(30);
        await c.session.continue(last);
        expect(c.requests).toHaveLength(0);
    });
});
