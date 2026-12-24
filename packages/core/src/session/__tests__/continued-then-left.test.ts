// @vitest-environment node
/**
 * A reply failed after a tool had worked; the person pressed Continue, and the reply now asks for a yes. The session goes there:
 * the question is asked again, and what its turn closes as it ends is not saved over it.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteLogicConfig } from '../../config/logic-config.js';
import { Disk, openPage, payment, says, settle, tool } from '../../conversations/__tests__/saved-pages.js';
import type { AparteStreamEvent } from '../../types/chat.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

const lookUp = { type: 'tool_use', id: 'c0', name: 'look_up', input: {} } as AparteStreamEvent;
const cut = () => new ReadableStream({ start(c) { c.error(Object.assign(new Error('the network went'), { code: 'NETWORK_ERROR' })); } });

it.each([['a reply that was never cut', false], ['a reply carried on with Continue', true]])('%s: the question open when the session goes is asked on return', async (_what, carriedOn) => {
    const disk = new Disk();
    const tools = (config: AparteLogicConfig, page: { ran: string[] }): void => {
        config.registerTool({ name: 'look_up', description: 'Look up', inputSchema: { type: 'object', properties: {} } }, async (call) => ({ toolCallId: call.id, content: 'found' }));
        config.registerTool({ ...payment }, async (call) => { page.ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; });
    };
    const asks = [says('I pay. '), tool('c1')];
    const p = await openPage(disk, carriedOn ? [[lookUp], cut, asks] : [[lookUp], asks], { tools, maxRetries: 0 });
    void p.session.send('buy');
    if (carriedOn) {
        await vi.waitFor(() => expect(p.session.getMessages().at(-1)?.status).toBe('error'));
        await settle(20);
        void p.session.continue(p.session.getMessages().at(-1)!.id);
    }
    await p.until((now) => now.waiting.length === 1);
    await p.link.save();
    const id = p.session.getSnapshot().conversationId!;
    expect(disk.call(id, 'c1')?.status).toBe('awaiting-approval');
    p.session.dispose();
    await settle(60);
    const again = await openPage(disk, [[says('Paid.')]], { tools, link: { id } });
    await again.link.ready;
    await settle(60);
    expect({ disk: disk.call(id, 'c1')?.status, asked: again.session.getSnapshot().waiting.map((w) => w.id) }).toEqual({ disk: 'awaiting-approval', asked: ['c1'] });
});
