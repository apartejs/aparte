// @vitest-environment node
/**
 * A session kept in a conversation (`linkConversation`; React Native, `useChatSession`): the person says yes and the screen
 * goes, `dispose()`, while the store writes it. What had not left is asked again when the conversation is opened.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import { Disk, openPage, says, settle, tool } from '../../conversations/__tests__/saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

const asked = async (disk: Disk, id: string, options: object = {}) => {
    disk.slow = 0;
    const again = await openPage(disk, [[says('Paid.')]], { link: { id }, ...options });
    await again.link.ready;
    await settle(60);
    return again.session.getSnapshot().waiting.map((w) => w.id);
};

it('the page’s own loop: gone while the yes is written', async () => {
    const disk = new Disk();
    const p = await openPage(disk, [[says('I pay. '), tool('c1')]]);
    void p.session.send('buy');
    await p.until((now) => now.waiting.length === 1);
    const id = p.session.getSnapshot().conversationId!;
    await p.link.save();
    disk.slow = 40;
    void p.session.answer('c1', { action: 'accept' });
    await settle(10);
    p.session.dispose();
    await settle(300);
    expect({ paid: p.ran, asked: await asked(disk, id) }).toEqual({ paid: [], asked: ['c1'] });
});

it('a server’s pause: gone while it is written that the answer leaves', async () => {
    const disk = new Disk(), told: unknown[] = [];
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = run.emitter as (e: object) => void;
        emit({ type: 'run-start' });
        if (run.deferral) { told.push(run.deferral.outcomes); for (const e of [{ type: 'tool-resolved', toolCallId: 'c1', result: 'paid' }, { type: 'run-done' }]) emit(e); return undefined; }
        for (const e of [{ type: 'tool-start', toolCallId: 'c1', name: 'pay', input: {} }, { type: 'tool-awaiting-approval', toolCallId: 'c1', name: 'pay', input: {} },
            { type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'pay', input: {}, reason: 'approval' }] }]) emit(e);
        return undefined;
    };
    const p = await openPage(disk, [], { streamRunner: streamRunner as never });
    void p.session.send('buy');
    await p.until((now) => now.waiting.length === 1);
    const id = p.session.getSnapshot().conversationId!;
    await p.link.save();
    disk.slow = 40;
    void p.session.answer('c1', { action: 'accept' });
    const row = () => p.session.getMessages().at(-1)!.segments!.find((s) => s.type === 'tool_call') as { deferred?: unknown } | undefined;
    await vi.waitFor(() => expect(row()?.deferred).toBeUndefined(), { interval: 1 });
    p.session.dispose();
    await settle(300);
    expect({ told: told.length, asked: await asked(disk, id, { streamRunner }) }).toEqual({ told: 0, asked: ['c1'] });
});

it('a question open, gone before the store has created the conversation', async () => {
    const disk = new Disk();
    const p = await openPage(disk, [[says('I pay. '), tool('c1')]]);
    disk.slow = 100;
    void p.session.send('buy');
    await p.until((now) => now.waiting.length === 1);
    const id = p.session.getSnapshot().conversationId!;
    p.session.dispose();
    await settle(600);
    expect(disk.rows.has(id)).toBe(true);
    expect(await asked(disk, id)).toEqual(['c1']);
});
