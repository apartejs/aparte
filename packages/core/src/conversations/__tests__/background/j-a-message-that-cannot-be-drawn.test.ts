// @vitest-environment jsdom
/**
 * A stored message core cannot draw — a tool's renderer that no longer reads an old result, a text that came
 * back null — costs that message alone. The conversation stopped loading there, and the next save wrote it
 * without everything after it.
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
});
