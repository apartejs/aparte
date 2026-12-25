// @vitest-environment node
/**
 * An agent on a server asks the person something, by a tool of the page. The conversation is opened in a second tab, and the first
 * is closed: the question is there when it is opened again, and the server gets its answer. With aparté's own handler, runner and
 * signed ticket.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { createAgentStreamRunner } from '../../client/agent-runner.js';
import type { AparteLogicConfig } from '../../config/logic-config.js';
import { requestUserInput } from '../../elicitation/index.js';
import { createAparteAgentHandler } from '../../transport/agent-handler.js';
import type { AparteAIProvider } from '../../types/model-provider.js';
import { Disk, openPage, settle } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

it.each([['the first tab is closed', false], ['the first tab answers', true]] as const)('a question open in two tabs: %s', async (_what, answers) => {
    const asked: { role: string; content: unknown; toolCallId?: string }[][] = [], scripts = [[{ type: 'tool_use', id: 'a1', name: 'ask_user', input: { q: 'Which one?' } }], [{ type: 'text', delta: 'Thanks.' }]];
    const provider = {
        id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [],
        chat: async (request: { messages: never[] }) => { asked.push(structuredClone(request.messages)); const events = scripts.shift() ?? []; return new ReadableStream({ start(c) { for (const e of [...events, { type: 'done' }]) c.enqueue(e); c.close(); } }); },
    } as unknown as AparteAIProvider;
    const handler = createAparteAgentHandler({ providers: { p: provider }, authorize: () => true, secret: 'a-secret-that-is-at-least-32-characters', crypto: webcrypto.subtle as unknown as SubtleCrypto, clientTools: ['ask_user'], tools: [] });
    const fetch = (async (url: string, init: RequestInit) => handler(new Request(`http://server${url}`, { method: init.method!, headers: init.headers!, body: init.body! }))) as unknown as typeof globalThis.fetch;
    const page = {
        streamRunner: createAgentStreamRunner({ endpoint: '/api/agent', fetch }),
        tools: (config: AparteLogicConfig): void => {
            config.registerTool({ name: 'ask_user', description: 'Ask the person', inputSchema: { type: 'object', properties: {} } }, async (call, signal, context) => {
                const { content } = await requestUserInput({ message: 'Which one?', options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }], signal, target: context!.target! }) as { content: unknown };
                return { toolCallId: call.id, content: String(content) };
            });
        },
    };
    const disk = new Disk();
    const first = await openPage(disk, [], page);
    void first.session.send('ask me');
    await first.until((now) => now.waiting[0]?.kind === 'question');
    await settle(30);
    const id = first.session.getSnapshot().conversationId!;
    const second = await openPage(disk, [], { ...page, link: { id } });
    await second.link.ready;
    await settle(80);
    if (answers) { await first.session.answer(first.session.getSnapshot().waiting[0]!.id, { action: 'accept', content: 'left' }); await settle(120); await first.link.save(); }
    first.close(); second.close();
    const again = await openPage(disk, [], { ...page, link: { id } });
    await again.link.ready;
    await settle(80);
    if (!answers) {
        expect(again.session.getSnapshot().waiting.map((w) => w.kind)).toEqual(['question']);
        await again.session.answer(again.session.getSnapshot().waiting[0]!.id, { action: 'accept', content: 'left' });
        await settle(120);
    }
    expect(asked.at(-1)!.find((m) => m.role === 'tool')?.content).toBe('left');
});
