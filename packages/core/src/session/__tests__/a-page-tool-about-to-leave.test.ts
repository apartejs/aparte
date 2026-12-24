// @vitest-environment node
/**
 * A server's loop paused on a tool of the page. The session goes while it is written that the tool leaves: the tool has not
 * begun. Opened again, it runs, once; the server is not told that it "may have run".
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteLogicConfig } from '../../config/logic-config.js';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import { Disk, openPage, settle } from '../../conversations/__tests__/saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

it('gone before the tool has begun: it runs on return, once', async () => {
    const disk = new Disk(), told: unknown[] = [], mails: string[] = [];
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = run.emitter as (e: object) => void;
        emit({ type: 'run-start' });
        if (run.deferral) { told.push(run.deferral.outcomes); for (const e of [{ type: 'tool-resolved', toolCallId: 'c1', result: 'sent' }, { type: 'run-done' }]) emit(e); return undefined; }
        for (const e of [{ type: 'tool-start', toolCallId: 'c1', name: 'mail', input: {} }, { type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'mail', input: {}, reason: 'external' }] }]) emit(e);
        return undefined;
    };
    const tools = (config: AparteLogicConfig): void => config.registerTool({ name: 'mail', description: 'Mail', inputSchema: { type: 'object', properties: {} } }, async (call) => { mails.push(call.id); return { toolCallId: call.id, content: 'sent' }; });
    const page = { streamRunner: streamRunner as never, tools };
    const p = await openPage(disk, [], page);
    await p.link.ready;
    disk.slow = 40;
    void p.session.send('mail them');
    const row = () => p.session.getMessages().at(-1)?.segments?.find((s) => s.type === 'tool_call') as { deferred?: { begun?: true } } | undefined;
    await vi.waitFor(() => expect(row()?.deferred?.begun).toBe(true), { interval: 1, timeout: 2000 });
    const id = p.session.getSnapshot().conversationId!;
    const before = [...mails];
    p.session.dispose();
    await settle(400);
    disk.slow = 0;
    const again = await openPage(disk, [], { ...page, link: { id } });
    await again.link.ready;
    await settle(80);
    expect({ before, mails, told }).toEqual({ before: [], mails: ['c1'], told: [{ c1: { kind: 'result', content: 'sent' } }] });
});
