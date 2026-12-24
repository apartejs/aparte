// @vitest-environment jsdom
/** An app keeps its conversations on its server, whose segments have ids of their own: a call's row follows all the same. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestUserInput } from '../../../index.js';
import { rowIdOf } from '../../../session/row-of-a-call.js';
import type { AparteSegment, AparteToolCallSegment } from '../../../types/index.js';
import { closePages, page, tick, until } from './bench.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });
const call = (id: string, callId: string): AparteSegment => ({ id, type: 'tool_call', status: 'awaiting-approval', toolCall: { id: callId, name: 'pay', input: {} } }) as AparteToolCallSegment;
const fromTheServer = () => new Map<string, unknown>([['s1', {
    id: 's1', title: 'Buy', createdAt: 1, updatedAt: 2,
    messages: [
        { id: 'u1', role: 'user', content: 'buy', timestamp: 1 },
        { id: 'a1', role: 'assistant', content: '', timestamp: 2, segments: [call('row-0193', 'c1')] },
    ],
}]]);

it.each([['Approve', 'resolved', ['c1']], ['Reject', 'rejected', []]])('%s: its row says it, and no other is added', async (label, status, expected) => {
    const ran: string[] = [];
    const p = await page({ disk: fromTheServer(), tools: (c) => c.registerTool({ name: 'pay', description: 'x', inputSchema: { type: 'object' }, needsApproval: true } as never, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; }) });
    await p.open('s1');
    await until(() => expect(p.panel()).toContain('pay'));
    p.press(label);
    await until(() => expect(p.replies).toHaveLength(1));
    await p.replies[0]!.text('Done.');
    await p.replies[0]!.end();
    await until(() => expect(p.saved('s1')).toEqual(['u:buy', `a:<pay:${status}>|Done.`]));
    expect(p.viewport.getMessages()[1].segments[0].id).toBe('row-0193');
    expect(p.el.querySelector('[data-segment-id="row-0193"]')!.getAttribute('data-status')).toBe(status);
    expect(ran).toEqual(expected);
});

describe('which row', () => {
    it('the one named after the call first, else the one that holds it, else the name it would have', () => {
        expect(rowIdOf([call('x', 'c1'), call('tool-c1', 'c1')], 'c1')).toBe('tool-c1');
        expect(rowIdOf([call('x', 'c1')], 'c1')).toBe('x');
        expect(rowIdOf([call('x', 'c2')], 'c1')).toBe('tool-c1');
        expect(rowIdOf(undefined, 'c1')).toBe('tool-c1');
    });
});

it('a page closed on a tool\'s own question: the row says the page was closed, and Retry asks again', async () => {
    const tools = (c: any) => c.registerTool({ name: 'ask', description: 'x', inputSchema: { type: 'object' } }, async (call: any, signal: AbortSignal, ctx: any) => {
        const answer = await requestUserInput({ message: 'Which colour?', target: ctx.target, signal });
        return { toolCallId: call.id, content: answer.action === 'accept' ? answer.content : 'none' };
    });
    const before = await page({ tools });
    before.send('paint');
    await until(() => expect(before.replies).toHaveLength(1));
    await tick();
    const id = before.controller.activeId!;
    await before.replies[0]!.call('c1', 'ask');
    void before.replies[0]!.end();
    await until(() => expect(before.panel()).toContain('Which colour?'));
    window.dispatchEvent(new Event('pagehide'));
    await tick(20);
    const disk = new Map<string, any>([[id, structuredClone(before.disk.get(id))]]);
    closePages();

    const after = await page({ tools, disk });
    await after.open(id);
    await tick(20);
    expect(after.panel()).toBe('');
    expect(after.seen()).toEqual(['u:paint', 'a:<ask:aborted>!page']);
    expect(after.screen()).toContain('Page closed mid-run');
    const [question] = after.viewport.getMessages();
    window.dispatchEvent(new CustomEvent('aparte-retry', { detail: { messageId: after.viewport.getMessages()[1].id, targetId: after.el.id } }));
    await until(() => expect(after.replies).toHaveLength(1));
    expect(question.content).toBe('paint');
    await after.replies[0]!.call('c2', 'ask');
    void after.replies[0]!.end();
    await until(() => expect(after.panel()).toContain('Which colour?'));
});
