/**
 * What a tool is handed as its chat (`context.target`) where no element shows it: the messages, by the
 * methods a chat element has. A tool written for a page works in a session with none.
 *
 * @vitest-environment node
 */
import { expect, it } from 'vitest';
import type { AparteMessage } from '../../types/models.js';
import type { AparteSegment } from '../../types/segments.js';
import type { AparteStreamEvent } from '../../types/chat.js';
import { chat, says, texts, words } from './a-chat-in-node.js';

interface ChatElement {
    readonly id: string; readonly isConnected: boolean;
    getMessages(): AparteMessage[]; getMessage(id: string): AparteMessage | undefined;
    appendMessage(m: AparteMessage): void; updateMessage(id: string, u: Partial<AparteMessage>): void;
    addSegment(s: AparteSegment): void; updateSegment(id: string, u: object): void; appendToSegment(id: string, text: string): void; removeSegment(id: string): void;
    querySelector(s: string): unknown; querySelectorAll(s: string): unknown[];
    dispatchEvent(e: unknown): boolean; addEventListener(type: string, run: () => void): void; removeEventListener(type: string, run: () => void): void;
}

it('a tool reads and writes its chat through `context.target`, in the reply that called it', async () => {
    const { session, config } = chat([[{ type: 'tool_use', id: 'c1', name: 'draw', input: {} } as AparteStreamEvent], [says('Done.')]], { id: 'mine' });
    let read: unknown;
    config.registerTool({ name: 'draw', description: 'Draw', inputSchema: { type: 'object', properties: {} } }, async (call, _signal, context) => {
        const target = context!.target as unknown as ChatElement;
        read = { id: target.id, there: target.isConnected, asked: target.getMessages().map((m) => m.content), reply: target.getMessage(target.getMessages()[1]!.id)?.role };
        target.addSegment({ id: 'card', type: 'text', content: 'a' } as AparteSegment);
        target.appendToSegment('card', 'b');
        target.updateSegment('card', { content: 'ab, drawn' });
        target.addSegment({ id: 'draft', type: 'text', content: 'x' } as AparteSegment);
        target.removeSegment('draft');
        target.updateMessage(target.getMessages()[0]!.id, { metadata: { drawn: true } });
        // On no page: nothing to find in it, and nobody hears it.
        const heard = (): void => { throw new Error('nothing is said here'); };
        target.addEventListener('aparte-message-done', heard);
        expect(target.dispatchEvent({ type: 'aparte-message-done' })).toBe(true);
        target.removeEventListener('aparte-message-done', heard);
        expect([target.querySelector('*'), target.querySelectorAll('*')]).toEqual([null, []]);
        return { toolCallId: call.id, content: 'drawn' };
    });
    await session.send('draw me one');
    expect(read).toEqual({ id: 'mine', there: false, asked: ['draw me one', ''], reply: 'assistant' });
    const [asked, reply] = session.getMessages();
    expect(asked!.metadata).toEqual({ drawn: true });
    expect(reply!.segments!.map((s) => s.id)).toEqual(expect.arrayContaining(['card']));
    expect(reply!.segments!.some((s) => s.id === 'draft')).toBe(false);
    expect(words(reply)).toBe('ab, drawnDone.');
});

it('a message a tool adds is in the chat, and a text file is read as text', async () => {
    const { session, config, requests } = chat([[{ type: 'tool_use', id: 'c1', name: 'note', input: {} } as AparteStreamEvent], []]);
    config.registerTool({ name: 'note', description: 'Note', inputSchema: { type: 'object', properties: {} } }, async (call, _signal, context) => {
        (context!.target as unknown as ChatElement).appendMessage({ id: 'n', role: 'assistant', kind: 'notice', content: 'Saved', timestamp: 1 } as AparteMessage);
        return { toolCallId: call.id, content: 'ok' };
    });
    const file = Object.assign(new Blob(['buy bread'], { type: 'text/plain' }), { name: 'notes.txt' }) as unknown as File;
    await session.send({ content: 'read it', files: [file] });
    expect(JSON.stringify(requests[0]!.messages)).toContain('buy bread');
    expect(texts(session)).toEqual(['read it', '', '']);
    expect(session.getMessage('n')).toMatchObject({ kind: 'notice', content: 'Saved' });
});

it('a call id that comes back in a later reply: the reply in progress is written, then the latest that holds it', async () => {
    // A loop of the app's own, that numbers its calls anew in each reply.
    const streamRunner = async ({ emitter, toolLookup, signal }: { emitter: (event: object) => void; signal: AbortSignal; toolLookup: (name: string) => (call: object, signal: AbortSignal) => Promise<unknown> }): Promise<undefined> => {
        emitter({ type: 'run-start' });
        emitter({ type: 'tool-start', toolCallId: 'call-1', name: 'look', input: {} });
        await toolLookup('look')({ id: 'call-1', name: 'look', input: {} }, signal);
        emitter({ type: 'run-done' });
        return undefined;
    };
    const { session, config } = chat([], { streamRunner: streamRunner as never });
    let replies = 0, target!: ChatElement;
    config.registerTool({ name: 'look', description: 'Look', inputSchema: { type: 'object', properties: {} } }, async (call, _signal, context) => {
        target = context!.target as unknown as ChatElement;
        target.updateSegment('tool-call-1', { result: `at work ${++replies}` });
        return { toolCallId: call.id, content: '' };
    });
    await session.send('a');
    await session.send('b');
    const results = (): unknown[] => session.getMessages().filter((m) => m.role === 'assistant').map((m) => (m.segments!.find((s) => s.type === 'tool_call') as { result?: string }).result);
    expect(results()).toEqual(['at work 1', 'at work 2']);
    target.updateSegment('tool-call-1', { result: 'late' });
    expect(results()).toEqual(['at work 1', 'late']);
});
