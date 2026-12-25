// @vitest-environment node
/**
 * A server's loop paused on a call of its sub-agent that needs a yes (it pays, on the server). The reply is open in two places. The
 * yes is given in the first, and the server pays; the question still shows in the second. A ticket is not single-use: a yes there
 * must not reach the server, or it pays twice. The reply's own call is refused there already.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import { Disk, openPage, settle } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

it.each([['the reply’s own call', undefined], ['a call of its sub-agent', 'agent-1']] as const)('%s, allowed in two tabs: the server is told once', async (_whose, agentId) => {
    const disk = new Disk(), told: unknown[] = [];
    const streamRunner = async ({ emitter, deferral }: AparteStreamRunOptions) => {
        const emit = emitter as (e: object) => void;
        emit({ type: 'run-start' });
        if (deferral) {
            told.push(deferral.outcomes);
            for (const e of [{ type: 'turn-start' }, { type: 'text-delta', delta: 'Paid.' }, { type: 'text-flush' }, { type: 'run-done' }]) emit(e);
            return undefined;
        }
        if (agentId) emit({ type: 'agent-start', agentId, name: 'Buyer' });
        else for (const e of [{ type: 'tool-start', toolCallId: 'x1', name: 'pay', input: {} }, { type: 'tool-awaiting-approval', toolCallId: 'x1', name: 'pay', input: {} }]) emit(e);
        emit({ type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'x1', name: 'pay', input: { euros: 3 }, reason: 'approval', ...(agentId ? { agentId } : {}) }] });
        return undefined;
    };
    const first = await openPage(disk, [], { streamRunner: streamRunner as never });
    void first.session.send('buy it');
    await first.until((now) => now.waiting.length === 1);
    await settle(20);
    await first.link.save();
    const second = await openPage(disk, [], { streamRunner: streamRunner as never, link: { id: first.session.getSnapshot().conversationId! } });
    await second.until((now) => now.waiting.length === 1);
    await first.session.answer('x1', { action: 'accept' });
    await first.until((now) => now.status === 'idle');
    await first.link.save();
    await settle(20);
    await second.session.answer('x1', { action: 'accept' });
    await settle(60);
    expect(told).toHaveLength(1);
});
