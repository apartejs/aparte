// @vitest-environment jsdom
/**
 * A stored reply with a text that came back `null`, or a part of a type nothing knows, next to a call that waits for the person.
 * The part costs itself alone; the call is asked again, runs once, and what it gave is on the disk.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AparteConfig } from '../../../index.js';
import { closePages, page, tick, until, type PageOptions } from './bench.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });

const parts: [string, object][] = [
    ['a text that is null', { id: 's', type: 'text', content: null }],
    ['a text without its content', { id: 's', type: 'text' }],
    ['a type nothing knows, with an object in it', { id: 's', type: 'martian', content: { a: 1 } }],
    ['a type nothing knows, with a fallback', { id: 's', type: 'martian', fallback: 'A card' }],
    ['a reasoning that is null', { id: 's', type: 'thinking', content: null }],
    ['a part that is null', null as never],
];

describe('a stored reply with a call that waits', () => {
    for (const [what, part] of parts) for (const order of ['before', 'after'] as const) {
        it(`${what}, ${order} the call: it is asked again, runs once, and the conversation goes on and is kept`, async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            const ran: string[] = [];
            const call = { id: 'tool-c', type: 'tool_call', status: 'awaiting-approval', toolCall: { id: 'c', name: 'pay', input: { amount: 5 } } };
            const messages = [
                { id: 'u1', role: 'user', content: 'pay it', timestamp: 1 },
                { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', model: { providerId: 'p', modelId: 'm' }, segments: order === 'before' ? [part, call] : [call, part] },
            ];
            const disk = new Map<string, unknown>([['c', { id: 'c', title: 'c', createdAt: 1, updatedAt: 1, messages, tree: { headId: 'a1', messages: messages.map((message, i) => ({ message, parentId: i ? messages[i - 1]!.id : null })) } }]]);
            const p = await page({ disk, tools: (config: AparteConfig) => {
                config.registerTool({ name: 'pay', description: 'pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (x) => { ran.push(x.id); return { toolCallId: x.id, content: 'paid' }; });
            } } as PageOptions);
            let opened = 'ok';
            try { await p.open('c'); } catch (e) { opened = String(e); }
            await tick(20);
            const asked = p.panel().includes('Approve');
            if (asked) {
                p.press('Approve');
                await until(() => expect(p.replies.length).toBe(1)).catch(() => {});
                if (p.replies[0]) { await p.replies[0].text('done, it is paid'); await p.replies[0].end(); }
                await tick(30);
            }
            const n = p.replies.length;
            p.send('thanks');
            await tick(30);
            if (p.replies[n]) { await p.replies[n]!.text('you are welcome'); await p.replies[n]!.end(); }
            await tick(40);
            const kept = JSON.stringify(p.disk.get('c'));
            expect({
                opened, asked, ran, answered: p.replies.length, screen: p.screen().includes('you are welcome'),
                kept: ['paid', 'done, it is paid', 'thanks', 'you are welcome'].filter((w) => !kept.includes(w)),
            }).toEqual({ opened: 'ok', asked: true, ran: ['c'], answered: 2, screen: true, kept: [] });
        });
    }
});
