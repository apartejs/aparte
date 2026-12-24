// @vitest-environment jsdom
/**
 * A tool, a compactor and an observer are handed the session of the chat they run for: always in a
 * session of its own, and on a page once somebody asked for it. It stays that conversation's while the
 * chat shows another.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AparteLogicConfig } from '../../config/logic-config.js';
import { requestUserInput } from '../../elicitation/index.js';
import { chat, says, settle } from '../../session/__tests__/a-chat-in-node.js';
import type { AparteChatSession } from '../../types/session.js';
import type { AparteToolContext } from '../../types/tools.js';
import { sessionOf } from '../session-of.js';
import { chatPage, closePages } from './chat-page.js';

afterEach(closePages);
const look = { name: 'look', description: 'Look', inputSchema: { type: 'object', properties: {} } } as const;
const call = (name: string) => ({ type: 'tool_use', id: `c-${name}`, name, input: {} }) as never;

describe('what is handed a chat is handed its session', () => {
    it('with no page: the tool, the compactor, and a question asked for the session alone', async () => {
        const config = new AparteLogicConfig();
        const { session } = chat([[call('look')], [says('ok')]], {}, config);
        let context: AparteToolContext | undefined;
        const compacted: unknown[] = [];
        config.setCompactor({
            compact: async () => ({ ok: true, skipped: true, reason: 'empty' }), settled: async () => {},
            beforeSend: async (request: { session?: AparteChatSession }) => { compacted.push(request.session); return false; },
        } as never);
        config.registerTool({ ...look }, async (c, _signal, given) => {
            context = given;
            const answer = await requestUserInput({ message: 'Which?', schema: { type: 'string' }, session: given!.session! });
            return { toolCallId: c.id, content: answer.action === 'accept' ? String(answer.content) : 'none' };
        });
        session.subscribe(() => { for (const w of session.getSnapshot().waiting) void session.answer(w.id, { action: 'accept', content: 'red' }); });
        await session.send('go');
        expect(context!.session).toBe(session);
        expect(compacted[0]).toBe(session);
        expect(session.getMessages().at(-1)!.segments![0]).toMatchObject({ status: 'resolved', result: 'red' });
    });

    it('on a page: nothing until somebody asks, then the conversation’s own, wherever the chat went', async () => {
        const { chat: el, send, config, controller } = await chatPage();
        const seen: (AparteChatSession | undefined)[] = [], heard: (AparteChatSession | undefined)[] = [];
        const found: (AparteChatSession | null)[] = [];
        let go!: () => void;
        config.observeRunEvents((_event, about) => { heard.push(about.session); });
        config.registerTool({ ...look }, async (c, _signal, context) => {
            seen.push(context!.session);
            // On the first line, before any wait: what the element shows later may be another conversation.
            found.push(sessionOf(context!.target));
            await new Promise<void>((r) => { go = r; });
            return { toolCallId: c.id, content: 'seen' };
        });
        const reply = await send('one');
        reply.tool('c1', {});
        reply.end();
        expect(seen).toEqual([]);
        await settle(10);
        // `pay` is the page's tool; ours is `look`: a second question calls it.
        window.dispatchEvent(new CustomEvent('aparte-abort', { detail: { targetId: 'a' } }));
        await settle(10);
        expect(heard.filter(Boolean)).toEqual([]);
        const mine = sessionOf(el)!;
        config.setTransport({ chat: async () => new ReadableStream({ start(out) { out.enqueue(seen.length ? says('ok') : call('look')); out.enqueue({ type: 'done' }); out.close(); } }) } as never);
        void mine.send('look');
        await vi.waitFor(() => expect(seen).toEqual([mine]));
        expect(heard.at(-1)).toBe(mine);
        await controller.setConversationId(null);
        go();
        await vi.waitFor(() => expect(mine.getSnapshot().status).toBe('idle'));
        expect(mine.getMessages().at(-1)!.segments!.at(-1)).toMatchObject({ content: 'ok' });
        expect(sessionOf(el)).not.toBe(mine);
        expect(found).toEqual([mine]);
    });
});
