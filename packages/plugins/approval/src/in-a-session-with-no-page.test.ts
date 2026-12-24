/** The approval mode in a session with no page: the rule is logic, and needs nobody to ask. */
import { expect, it } from 'vitest';
import { AparteLogicConfig, createChatSession } from '@aparte/core/logic';
import { setupApproval } from './approval.js';

it('in `plan`, a tool that writes is refused with no question, and the model reads why', async () => {
    const config = new AparteLogicConfig();
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    const requests: { messages: unknown[] }[] = [], ran: string[] = [];
    config.setTransport({
        chat: async (_provider: unknown, request: { messages: unknown[] }) => {
            requests.push(request);
            return new ReadableStream({
                start(c) {
                    c.enqueue(requests.length === 1 ? { type: 'tool_use', id: 'c1', name: 'write_file', input: {} } : { type: 'text', delta: 'I only planned it.' });
                    c.enqueue({ type: 'done' });
                    c.close();
                },
            });
        },
    } as never);
    config.registerTool({ name: 'write_file', description: 'Write', inputSchema: { type: 'object', properties: {} } }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'ok' }; });
    const approval = setupApproval({ classify: { write: ['write_file'] }, mode: 'plan' }, config);
    const session = createChatSession({ config });
    let asked = 0;
    session.subscribe(() => { asked += session.getSnapshot().waiting.length; });
    await session.send('write it');
    expect([ran, asked, requests.length]).toEqual([[], 0, 2]);
    expect(JSON.stringify(requests[1]!.messages)).toMatch(/plan/i);
    approval.dispose();
});
