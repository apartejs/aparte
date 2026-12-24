/**
 * The same handler in a session with no page (`createChatSession`): its question waits in the
 * session's list, and the answer goes back to the model.
 */
import { expect, it } from 'vitest';
import { AparteLogicConfig, createChatSession } from '@aparte/core/logic';
import { askUserHandler, createAskUserTool } from './ask-user.js';

function chat(input: Record<string, unknown>) {
    const config = new AparteLogicConfig();
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    const requests: { messages: unknown[] }[] = [];
    config.setTransport({
        chat: async (_provider: unknown, request: { messages: unknown[] }) => {
            requests.push(request);
            return new ReadableStream({
                start(c) {
                    c.enqueue(requests.length === 1 ? { type: 'tool_use', id: 'c1', name: 'ask_user', input } : { type: 'text', delta: 'Noted.' });
                    c.enqueue({ type: 'done' });
                    c.close();
                },
            });
        },
    } as never);
    config.registerTool(createAskUserTool(), askUserHandler);
    return { session: createChatSession({ config }), requests };
}
/** What the model read back. */
const told = (requests: { messages: unknown[] }[]): string => JSON.stringify(requests.at(-1)!.messages);

it('one question: the answer reaches the model', async () => {
    const { session, requests } = chat({ question: 'Which colour?', options: [{ label: 'red' }, { label: 'blue' }] });
    session.subscribe(() => { for (const w of session.getSnapshot().waiting) void session.answer(w.id, { action: 'accept', content: 'red' }); });
    await session.send('paint it');
    expect(requests).toHaveLength(2);
    expect(told(requests)).toContain('red');
});

it('a refusal: the model reads that the person declined', async () => {
    const { session, requests } = chat({ question: 'Which colour?', options: [{ label: 'red' }] });
    session.subscribe(() => { for (const w of session.getSnapshot().waiting) void session.answer(w.id, { action: 'decline' }); });
    await session.send('paint it');
    expect(told(requests)).toMatch(/declined/i);
});

it('several questions are one form in the list', async () => {
    const { session, requests } = chat({ questions: [{ id: 'colour', question: 'Which colour?', options: ['red'] }, { id: 'size', question: 'Which size?', options: ['big'] }] });
    let fields: string[] = [];
    session.subscribe(() => {
        for (const w of session.getSnapshot().waiting) {
            if (w.kind !== 'question' || w.schema.type !== 'object') continue;
            fields = Object.keys(w.schema.properties);
            void session.answer(w.id, { action: 'accept', content: Object.fromEntries(fields.map((f, i) => [f, ['red', 'big'][i]])) });
        }
    });
    await session.send('paint it');
    expect(fields).toHaveLength(2);
    expect(told(requests)).toContain('big');
});
