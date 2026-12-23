/**
 * Nothing of a sub-agent reaches the model.
 *
 * The lane is kept on the call that opened it, in a field the history never reads: the next
 * turn sends the reply's own text, the call, and the call's result — the sub-agent's words,
 * reasoning and tool calls stay on the page. Driven end to end: a real client runs the turn
 * in our own loop, the tool opens a real sub-agent (`runSubAgent`), and the history is read
 * off the request of the next send.
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
    AparteClient,
    AparteConfig,
    runSubAgent,
    type AparteChatMessage,
    type AparteMessage,
    type AparteTool,
    type AparteToolHandler,
} from '@aparte/core';
import { setupSubagents, subagentOf } from '../index.js';
import { callIn, chat, textOfAll } from './harness.js';

let stop: (() => void) | undefined;
afterEach(() => {
    document.body.innerHTML = '';
    stop?.();
});

/** One stream per model id, each answering its turns in order; past the end, `done`. */
function transport(scripts: Record<string, unknown[][]>) {
    const turns: Record<string, number> = {};
    return {
        chat: (_provider: unknown, request: { modelId: string }) => new ReadableStream({
            start(controller) {
                const n = turns[request.modelId] ?? 0;
                turns[request.modelId] = n + 1;
                for (const event of scripts[request.modelId]?.[n] ?? []) controller.enqueue(event);
                controller.enqueue({ type: 'done' });
                controller.close();
            },
        }),
    };
}

/** Starts the client, sends on the chat as the composer does, and waits for the turn to end. */
async function send(client: AparteClient, chat: HTMLElement, content: string): Promise<void> {
    const listening = new AbortController();
    const ended = new Promise<void>((resolve) => {
        for (const end of ['done', 'error', 'aborted']) {
            chat.addEventListener(`aparte-message-${end}`, () => resolve(), { signal: listening.signal });
        }
    });
    client.start();
    try {
        chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content } }));
        await ended;
        // What the turn writes on its way out, after it said it ended.
        await new Promise((resolve) => { setTimeout(resolve, 0); });
    } finally {
        listening.abort();
        client.stop();
    }
}

const tool = (name: string): AparteTool => ({ name, description: name, inputSchema: { type: 'object', properties: {} } } as AparteTool);

describe('nothing of a sub-agent reaches the model', () => {
    it('the next send carries the call and its result, and none of the lane', async () => {
        const config = new AparteConfig();
        config.registerAIProvider({
            id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }),
            getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '',
        } as never);
        config.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
        config.setKeyProvider(() => 'k');
        const readFile: AparteToolHandler = async (call) => ({ toolCallId: call.id, content: 'SECRET FILE BODY' });
        const delegate: AparteToolHandler = async (call, signal, context) => {
            await runSubAgent(context!.run!, {
                name: 'Researcher',
                request: { modelId: 'child', messages: [{ role: 'user', content: 'read it' }] },
            }, signal);
            return { toolCallId: call.id, content: 'The parser is fine.' };
        };
        config.registerTool(tool('read_file'), readFile);
        config.registerTool(tool('delegate'), delegate);
        const requests: { modelId: string; messages: AparteChatMessage[] }[] = [];
        const scripted = transport({
            m: [
                [{ type: 'text', delta: 'Let me delegate.' }, { type: 'tool_use', id: 'c1', name: 'delegate', input: {} }],
                [{ type: 'text', delta: 'All good.' }],
            ],
            child: [
                [{ type: 'thinking', delta: 'CHILD REASONING' }, { type: 'text', delta: 'CHILD WORDS' }, { type: 'tool_use', id: 'r1', name: 'read_file', input: {} }],
                [{ type: 'text', delta: 'CHILD CONCLUSION' }],
            ],
        });
        config.setTransport({
            chat: (provider: unknown, request: { modelId: string; messages: AparteChatMessage[] }) => {
                requests.push(request);
                return scripted.chat(provider, request);
            },
        } as never);
        stop = setupSubagents({}, config);

        // An empty transcript: the send writes the question and the reply.
        const c = chat({ config, messages: [] });
        const client = new AparteClient({ config, autoRegister: false, targetResolver: () => c.viewport });
        await send(client, c.viewport, 'Go');
        const replyId = c.viewport.getMessages().at(-1)!.id;

        // The lane is on the page, on the call.
        const lane = subagentOf(callIn(c.viewport.getMessage(replyId)!.segments!, 'c1')!)!;
        expect(textOfAll(lane.segments)).toContain('CHILD CONCLUSION');
        expect(callIn(lane.segments, 'r1')).toBeDefined();

        // The next send.
        await send(client, c.viewport, 'Next question');
        const sent = requests.at(-1)!.messages;
        const wire = JSON.stringify(sent);
        for (const secret of ['CHILD REASONING', 'CHILD WORDS', 'CHILD CONCLUSION', 'SECRET FILE BODY', 'read_file', 'r1']) {
            expect(wire).not.toContain(secret);
        }
        const calls = sent.flatMap((m) => m.toolCalls ?? []);
        expect(calls.map((call) => [call.id, call.name])).toEqual([['c1', 'delegate']]);
        const answers = sent.filter((m) => m.role === 'tool');
        expect(answers.map((m) => [m.toolCallId, m.content])).toEqual([['c1', 'The parser is fine.']]);
        expect(sent.at(-1)).toMatchObject({ role: 'user', content: 'Next question' });
        expect((c.viewport.getMessage(replyId) as AparteMessage).segments!.map((s) => s.type)).toEqual(['text', 'tool_call', 'text']);
    });
});
