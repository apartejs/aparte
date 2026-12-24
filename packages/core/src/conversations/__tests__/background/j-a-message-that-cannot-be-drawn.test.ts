// @vitest-environment jsdom
/**
 * A stored message core cannot draw — a tool's renderer that no longer reads an old result, a text that came
 * back null — costs that message alone. The conversation stopped loading there, and the next save wrote it
 * without everything after it (R6 of the review of `next` on 2026-12-24).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AparteConfig } from '../../../index.js';
import { closePages, nth, page, tick, type PageOptions } from './bench.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });

describe('a message that cannot be drawn', () => {
    const rows = (bad: object): object[] => [
        { id: 'u1', role: 'user', content: 'one', timestamp: 1 },
        { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', ...bad },
        { id: 'u2', role: 'user', content: 'two', timestamp: 3 },
        { id: 'a2', role: 'assistant', content: 'the last', timestamp: 4, status: 'completed' },
    ];
    const throws = (config: AparteConfig): void => config.registerToolRenderer('old', { render: () => { throw new Error('a shape it no longer reads'); } });
    const damages: [string, object, PageOptions][] = [
        ['its tool is drawn by a renderer that throws', { segments: [{ id: 's', type: 'tool_call', status: 'resolved', toolCall: { id: 'c', name: 'old', input: {} }, result: 'x' }] }, { tools: throws }],
        ['its text is null', { segments: [{ id: 's', type: 'text', content: null }] }, {}],
    ];
    for (const [what, bad, options] of damages) for (const tree of [false, true]) {
        it(`${what}, ${tree ? 'with' : 'without'} versions kept: those after it stay, on the screen and on the disk`, async () => {
            const said = vi.spyOn(console, 'error').mockImplementation(() => {});
            const messages = rows(bad);
            const disk = new Map<string, unknown>([['c', {
                id: 'c', title: 'c', createdAt: 1, updatedAt: 1, messages,
                ...(tree ? { tree: { headId: 'a2', messages: messages.map((message, i) => ({ message, parentId: i ? (messages[i - 1] as { id: string }).id : null })) } } : {}),
            }]]);
            const p = await page({ ...options, disk });
            await p.open('c');
            expect(p.viewport.getMessages().map((m: { id: string }) => m.id)).toEqual(['u1', 'a1', 'u2', 'a2']);
            expect(p.screen()).toContain('the last');
            p.send('I go on');
            await (await nth(p, 1)).end();
            await tick(20);
            expect(p.saved('c')).toEqual(expect.arrayContaining(['u:two', 'a:the last', 'u:I go on']));
            // Not without a word: a developer is told which drawing failed.
            expect(said).toHaveBeenCalled();
        });
    }

    it('during a reply: one that throws as its result is set up still follows the call', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const p = await page({ tools: (config) => {
            config.registerTool({ name: 'card', description: 'card', inputSchema: { type: 'object', properties: {} } }, async (call) => ({ toolCallId: call.id, content: 'x' }));
            config.registerToolRenderer('card', { render: (s) => `<div class="mine">${s.status}</div>`, setup: (_el, s) => { if (s.status === 'resolved') throw new Error('no'); } });
        } });
        p.send('show');
        await (await nth(p, 1)).call('c', 'card');
        void p.replies[0]!.end();
        await (await nth(p, 2)).end();
        await tick(20);
        const reply = p.viewport.getMessages().at(-1);
        const row = reply.segments.find((s: { type: string }) => s.type === 'tool_call');
        p.viewport.updateSegment(reply.id, row.id, { status: 'failed' });
        expect(p.el.querySelectorAll(`[data-segment-id="${row.id}"]`)).toHaveLength(1);
        expect(p.screen()).toContain('failed');
    });

    it('during a reply too: a renderer that throws on the result leaves its words, and the reply goes on', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const p = await page({ tools: (config) => {
            config.registerTool({ name: 'card', description: 'card', inputSchema: { type: 'object', properties: {} } }, async (call) => ({ toolCallId: call.id, content: 'x' }));
            config.registerToolRenderer('card', { render: (s) => { if (s.status === 'resolved') throw new Error('no'); return '<div class="mine">waiting</div>'; } });
        } });
        p.send('show');
        await (await nth(p, 1)).call('c', 'card');
        void p.replies[0]!.end();
        await (await nth(p, 2)).text('after it');
        await p.replies[1]!.end();
        await tick(20);
        expect(p.screen()).not.toContain('waiting');
        expect(p.screen()).toContain('after it');
    });
});
