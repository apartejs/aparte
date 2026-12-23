// @vitest-environment jsdom
/**
 * A save writes the reply down; it does not draw it again.
 *
 * Under a framework the reply lives in the framework's own list, and every save brings the
 * viewport's tree up to it (`exportTree` → `syncRepoFromMessages`). That went through the
 * viewport's `updateMessage`, which also draws: a reply being written had always changed, so
 * each save, every five seconds and once more as the turn ended, rebuilt all its rows. A
 * reasoning block the reader had opened closed under them, as did a tool row and the turn's
 * fold, and what they had scrolled inside went back to its top.
 *
 * What is real is the host, the viewport, its tree and the bubble; the framework is the few
 * lines every wrapper runs after a render.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { AparteChatHost, type AparteChatHostBinding } from '../aparte-chat-host.js';
import '../../components/viewport/aparte-chat-viewport.js';
import '../../components/bubble/aparte-chat-bubble.js';
import { aparteGlobalConfig } from '../../config/index.js';
import { registerDefaultRenderers } from '../../renderers/index.js';
import type { ExportedMessageRepository } from '../../runtime/message-repository.js';
import type { AparteMessage, AparteSegment } from '../../types/index.js';

type Viewport = HTMLElement & { addMessage?: unknown; exportTree(): ExportedMessageRepository };

async function setup() {
    registerDefaultRenderers();
    const root = document.createElement('div');
    root.setAttribute('data-aparte-chat', '');
    root.id = 'h1';
    const viewport = document.createElement('aparte-chat-viewport') as Viewport;
    viewport.setAttribute('framework-managed', '');
    root.appendChild(viewport);
    document.body.appendChild(root);
    await vi.waitFor(() => expect(typeof viewport.addMessage).toBe('function'));

    let messages: AparteMessage[] = [];
    const binding: AparteChatHostBinding = {
        hostId: 'h1', host: root, viewport,
        getMessages: () => messages,
        setMessages: (m) => { messages = m; },
        afterRender: (cb) => cb(),
    };
    const host = new AparteChatHost(binding, {});
    host.bind();

    /** What a framework does after every render: paint missing bubbles, then reconcile. */
    const render = (): void => {
        for (const m of messages) {
            let bubble = viewport.querySelector(`aparte-chat-bubble[message-id="${m.id}"]`);
            if (!bubble) {
                bubble = document.createElement('aparte-chat-bubble');
                bubble.setAttribute('message-id', m.id);
                bubble.setAttribute('data-role', m.role);
                viewport.appendChild(bubble);
            }
            bubble.toggleAttribute('streaming', m.status === 'streaming');
        }
        host.syncBubbles();
    };
    /** What a save does: the tree brought up to the list, then read. */
    const save = (): AparteMessage => {
        host.syncRepoFromMessages();
        return viewport.exportTree().messages.find((entry) => entry.message.id === 'a1')!.message;
    };
    /** The host hands streamed words to the framework's list once per frame. */
    const frame = async (): Promise<void> => { await new Promise((resolve) => requestAnimationFrame(resolve)); render(); };
    const row = (segmentId: string) => viewport.querySelector<HTMLDetailsElement>(`[data-segment-id="${segmentId}"]`)!;

    host.appendMessage({ id: 'a1', role: 'assistant', timestamp: 1, status: 'streaming', segments: [] });
    render();
    return { host, viewport, render, frame, save, row };
}

const reasoning = { id: 'r1', type: 'thinking', content: 'First, ', isStreaming: true } as AparteSegment;
const call = (id: string): AparteSegment => ({
    id: `tool-${id}`, type: 'tool_call', toolCall: { id, name: 'search', input: { query: 'lake' } }, status: 'resolved', result: 'found',
} as AparteSegment);

afterEach(() => {
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
});

describe('a save of a reply a framework draws', () => {
    it('leaves what the reader opened open while the reply is written, and writes the reply down', async () => {
        const { host, render, frame, save, row } = await setup();
        host.addSegment({ ...reasoning } as AparteSegment);
        host.addSegment(call('c1'));
        render();
        const drawn = [row('r1'), row('tool-c1')];
        for (const el of drawn) el.open = true;
        host.appendToSegment('r1', 'the lake.');
        await frame();

        const saved = save();

        expect(row('r1'), 'the same row, not a redrawn one').toBe(drawn[0]);
        expect(row('tool-c1'), 'the same row, not a redrawn one').toBe(drawn[1]);
        expect(drawn.map((el) => el.open)).toEqual([true, true]);
        expect(saved.segments?.[0]).toMatchObject({ id: 'r1', content: 'First, the lake.' });
        expect(saved.segments).toHaveLength(2);

        // The tree now holds the list's own segments: what comes next still lands once in each.
        host.appendToSegment('r1', ' Then the shore.');
        await frame();
        expect((save().segments?.[0] as { content: string }).content).toBe('First, the lake. Then the shore.');
        expect(row('r1').querySelector('.aparte-thinking-content')!.textContent).toBe('First, the lake. Then the shore.');
    });

    it('leaves it open as the turn ends, and writes the finished reply down', async () => {
        const { host, render, save, row } = await setup();
        host.addSegment({ ...reasoning } as AparteSegment);
        host.addSegment({ id: 't1', type: 'text', content: 'The answer', isStreaming: true } as AparteSegment);
        render();
        save();
        const block = row('r1');
        block.open = true;
        host.appendToSegment('t1', ' is 42.');
        host.updateMessage('a1', { status: 'completed', usage: { inputTokens: 3, outputTokens: 5 } as AparteMessage['usage'] });
        render();

        const saved = save();

        expect(row('r1')).toBe(block);
        expect(block.open).toBe(true);
        expect(saved).toMatchObject({ status: 'completed', isStreaming: false, usage: { inputTokens: 3, outputTokens: 5 } });
        expect(saved.segments?.map((s) => [s.id, s.isStreaming])).toEqual([['r1', false], ['t1', false]]);
        expect((saved.segments?.[1] as { content: string }).content).toBe('The answer is 42.');
    });

    it('leaves a turn\'s fold the reader opened open', async () => {
        const { host, viewport, render, save } = await setup();
        aparteGlobalConfig.setTurnSummary(true);
        host.addSegment(call('c1'));
        host.addSegment(call('c2'));
        render();
        const fold = viewport.querySelector<HTMLDetailsElement>('.aparte-turn')!;
        fold.querySelector('summary')!.click();
        fold.open = true;
        host.addSegment({ id: 't1', type: 'text', content: 'Done.' } as AparteSegment);
        host.updateMessage('a1', { status: 'completed' });
        render();

        save();

        expect(viewport.querySelector('.aparte-turn')).toBe(fold);
        expect(fold.open).toBe(true);
    });
});
