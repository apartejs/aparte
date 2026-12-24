// @vitest-environment jsdom
/**
 * A tool fills the window and the reply fails. The next message goes out all the same: what the tools did is
 * in it, their long results are not, and an old conversation is summarised first.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createChatSession, contentToText, type AparteChatRequest, type AparteMessage } from '@aparte/core';
import { disposeAll, makeConfig, setup } from './helpers.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => { disposeAll(); vi.restoreAllMocks(); });

const earlier = (n: number): AparteMessage[] => Array.from({ length: n }, (_, i) =>
    ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', content: `m${i} ${'word '.repeat(300)}`, timestamp: i, status: 'completed' }) as AparteMessage);

it.each([['a short conversation', 0, false], ['a long one, summarised first', 8, true]])('%s', async (_name, before, summarised) => {
    const { cfg } = makeConfig('SUMMARY', 4_000);
    const requests: AparteChatRequest[] = [];
    let ran = 0;
    cfg.registerTool({ name: 'read', description: 'Read', inputSchema: { type: 'object', properties: {} } }, async (call) => {
        ran += 1;
        return { toolCallId: call.id, content: 'line '.repeat(6_000) };
    });
    cfg.setTransport({
        chat: async (_provider: unknown, request: AparteChatRequest) => {
            if (!request.tools?.length) return 'SUMMARY';
            requests.push(structuredClone(request));
            if (JSON.stringify(request.messages).length > 20_000) throw Object.assign(new Error('too long'), { code: 'USAGE_CONTEXT_EXCEEDED' });
            if (ran > 0) return 'Going on.';
            return new ReadableStream({ start(out) { out.enqueue({ type: 'tool_use', id: 'c1', name: 'read', input: {} }); out.enqueue({ type: 'done' }); out.close(); } });
        },
    } as never);
    setup({}, cfg);
    const session = createChatSession({ config: cfg, initial: earlier(before) });

    await session.send('read the log');
    expect(session.getMessages().at(-1)!.status).toBe('error');
    await session.send('continue');

    expect(session.getMessages().at(-1)).toMatchObject({ status: 'completed' });
    const last = requests.at(-1)!.messages;
    expect(last.some((m) => m.toolCalls?.[0]?.id === 'c1')).toBe(true);
    expect(last.find((m) => m.role === 'tool')!.content).toContain('dropped to make room');
    expect(contentToText(last.at(-1)!.content)).toBe('continue');
    expect(ran).toBe(1);
    expect(session.getMessages().some((m) => m.contextSummary)).toBe(summarised);
    session.dispose();
});
