/**
 * A yes that covers more than its call answers the ones that waited behind it, and they are not asked about. Each is the person's
 * yes all the same: the disk has it before the tool runs, so a page closed there does not take it for a call that never ran.
 *
 * @vitest-environment node
 */
import { runSubAgent } from '@aparte/engine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteLogicConfig } from '../../config/logic-config.js';
import type { AparteWaitingApproval } from '../../types/session.js';
import { Disk, openPage, says, settle, type Turn } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

const use = (id: string, name = 'run'): unknown => ({ type: 'tool_use', id, name, input: { cmd: 'ls' } });

it.each([
    ['the next call of the reply', [use('c1'), use('c2')]],
    ['a call that waited behind the question of a sub-agent', [use('s1', 'spawn'), use('c2')]],
])('%s', async (_which, calls) => {
    const disk = new Disk(), onDisk: Record<string, unknown> = {};
    let id = '';
    const tools = (hangs: string | null) => (config: AparteLogicConfig, page: { ran: string[] }): void => {
        let allowed = false;
        config.setApprovalPolicy(({ name }) => (allowed || name === 'spawn' ? { verdict: 'allow' } : { verdict: 'ask', scopes: [{ id: 'here', label: 'Here' }], granted: () => { allowed = true; } }));
        config.registerTool({ name: 'run', description: 'x', inputSchema: { type: 'object' } }, async (call) => {
            const kept = disk.call(id, call.id);
            onDisk[call.id] = kept && !kept.queued && kept.status === 'aborted' && kept.abortCause === 'page' ? 'has left' : kept?.status;
            page.ran.push(call.id);
            if (call.id === hangs) await new Promise(() => { /* the page closes on it */ });
            return { toolCallId: call.id, content: `ok ${call.id}` };
        });
        config.registerTool({ name: 'spawn', description: 'x', inputSchema: { type: 'object' }, parallel: true }, async (call, signal, context) => {
            let step = 0;
            const { text } = await runSubAgent(context!.run!, {
                name: 'one', request: { messages: [{ role: 'user', content: 'go' }], modelId: 'm' } as never,
                transportCall: (async () => new ReadableStream({ start(out) { out.enqueue(step++ === 0 ? use('w1') : says('Done.')); out.enqueue({ type: 'done' }); out.close(); } })) as never,
            }, signal);
            return { toolCallId: call.id, content: text };
        });
    };
    const page = await openPage(disk, [calls] as Turn[], { tools: tools('c2') });
    void page.session.send('go');
    await page.until((s) => s.waiting.length > 0);
    id = page.session.getSnapshot().conversationId!;
    await page.link.save();
    disk.slow = 30;
    await page.session.answer(page.session.getSnapshot().waiting[0]!.id, { action: 'accept', scope: 'here' });
    await vi.waitFor(() => expect(page.ran).toContain('c2'));
    page.close();
    disk.slow = 0;
    const again = await openPage(disk, [[says('ok')]] as Turn[], { tools: tools(null), link: { id } });
    await again.link.ready;
    await settle(40);
    const askedAsNew = again.session.getSnapshot().waiting.filter((w) => !(w as AparteWaitingApproval).mayHaveRun).map((w) => w.id);
    expect({ c2: onDisk['c2'], askedAsNew, ranAgain: again.ran }).toEqual({ c2: 'has left', askedAsNew: [], ranAgain: [] });
});
