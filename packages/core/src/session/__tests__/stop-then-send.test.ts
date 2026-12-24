// @vitest-environment node
/** A session with no page (React Native, `useChatSession`): Stop while a tool that does not hear its signal is at work, then a message. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import type { AparteLogicConfig } from '../../config/logic-config.js';
import { Disk, openPage, settle } from '../../conversations/__tests__/saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

it('a session: Stop on a tool of the page that does not hear it, under a server’s loop; the next message leaves', async () => {
    let asked = 0, end!: () => void;
    const work = new Promise<void>((r) => { end = r; }), ran: string[] = [];
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = run.emitter as (e: object) => void;
        emit({ type: 'run-start' });
        if (++asked === 1) {
            for (const e of [{ type: 'tool-start', toolCallId: 'c1', name: 'export', input: {} }, { type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'export', input: {}, reason: 'external' }] }]) emit(e);
            return undefined;
        }
        for (const e of [{ type: 'turn-start' }, { type: 'text-delta', delta: 'Sure.' }, { type: 'text-flush' }, { type: 'run-done' }]) emit(e);
        return undefined;
    };
    const tools = (config: AparteLogicConfig): void => config.registerTool({ name: 'export', description: 'Export', inputSchema: { type: 'object', properties: {} } }, async (call) => { ran.push(call.id); await work; return { toolCallId: call.id, content: 'exported' }; });
    const p = await openPage(new Disk(), [], { streamRunner: streamRunner as never, tools });
    void p.session.send('export it');
    await vi.waitFor(() => expect(ran).toEqual(['c1']));
    await settle(20);
    p.session.stop();
    await settle(60);
    const status = p.session.getSnapshot().status;
    void p.session.send('something else');
    await settle(150);
    const seen = { status, asked, waits: p.session.getSnapshot().queue.length };
    end();
    await settle(50);
    expect(seen).toEqual({ status: 'idle', asked: 2, waits: 0 });
});
