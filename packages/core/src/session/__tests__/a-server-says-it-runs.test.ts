// @vitest-environment node
/**
 * A loop on a server runs two tools of its own, one after the other. The second waited its turn, and the server says when it goes
 * on (`tool-running`): its row says so, on the screen and on the disk. The page has no rule to wait for on a call of the server's.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import type { AparteToolCallSegment } from '../../types/segments.js';
import { Disk, openPage, settle } from '../../conversations/__tests__/saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

it('the second tool of a server goes on: its row no longer says that it waits, and a page closed there says that it may have run', async () => {
    const disk = new Disk();
    let end!: () => void;
    const working = new Promise<void>((r) => { end = r; });
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = run.emitter as (e: object) => void;
        for (const e of [{ type: 'run-start' }, { type: 'turn-start' }, { type: 'tool-start', toolCallId: 'c1', name: 'search', input: {} },
            { type: 'tool-start', toolCallId: 'c2', name: 'send_mail', input: {}, queued: true }, { type: 'tool-resolved', toolCallId: 'c1', result: 'found' },
            { type: 'tool-running', toolCallId: 'c2' }]) emit(e);
        await working;
        for (const e of [{ type: 'tool-resolved', toolCallId: 'c2', result: 'sent' }, { type: 'run-done' }]) emit(e);
        return undefined;
    };
    const p = await openPage(disk, [], { streamRunner: streamRunner as never });
    void p.session.send('search, then mail');
    const row = (): AparteToolCallSegment => p.session.getMessages().at(-1)!.segments!.find((s) => s.type === 'tool_call' && (s as AparteToolCallSegment).toolCall.id === 'c2') as AparteToolCallSegment;
    await vi.waitFor(() => expect(row()).toBeDefined());
    await settle(20);
    await p.link.save();
    const kept = disk.call(p.session.getSnapshot().conversationId!, 'c2')!;
    const seen = { screen: [row().status, row().queued], disk: [kept.status, kept.abortCause, kept.queued] };
    end();
    await settle(20);
    expect(seen).toEqual({ screen: ['pending', undefined], disk: ['aborted', 'page', undefined] });
});
