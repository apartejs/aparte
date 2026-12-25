/** @vitest-environment jsdom */
/**
 * An app that runs its own loop writes a reply whose call waits for an approval, and the chat has no turn
 * of its own under way. Retry and the arrows stay off all the same: another version would leave a question
 * nobody can see, on a call that waits for ever.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AparteChatHost } from '../../host/aparte-chat-host.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../types/models.js';
import type { AparteToolCallSegment } from '../../types/segments.js';
import { settle } from '../../conversations/__tests__/saved-pages.js';
import { chatStoreNear } from '../../utils/chat-boundary.js';
import { sessionOf } from '../session-of.js';
import { chatPage, closePages } from './chat-page.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });
const call = (status: AparteToolCallSegment['status']): AparteToolCallSegment => ({ id: 's1', type: 'tool_call', status, toolCall: { id: 'c1', name: 'pay', input: {} } });
const thread = (status: AparteToolCallSegment['status']): AparteMessage[] => [
    { id: 'u', role: 'user', content: 'buy', timestamp: 1 },
    { id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [call(status)] },
];
/** Whether each button under the reply `r` is off. */
const off = (root: ParentNode, ...names: string[]): (boolean | undefined)[] =>
    names.map((name) => root.querySelector<HTMLButtonElement>(`aparte-chat-bubble[message-id="r"] ${name}`)?.disabled);

describe('a call that waits, in a reply the app writes', () => {
    it('turns Retry and the arrows off until it is settled, on screen and for code', async () => {
        const page = await chatPage({ kept: false });
        page.config.setBubbleActions({ retry: true });
        for (const message of thread('awaiting-approval')) page.viewport.appendMessage(message);
        page.viewport.addSiblingOf('r', { id: 'r2', role: 'assistant', content: 'another', timestamp: 3, status: 'completed' });
        page.viewport.navigateBranch('r2', 'prev');
        await settle();
        expect(page.viewport.getMessages().at(-1)!.id).toBe('r');
        expect(off(page.chat, '[data-action="retry"]', '.aparte-branch-next button')).toEqual([true, true]);
        expect(sessionOf(page.chat)!.can('r').retry).toBe(false);

        page.viewport.updateSegment('r', 's1', { status: 'resolved' } as never);
        await settle();
        expect(off(page.chat, '[data-action="retry"]', '.aparte-branch-next button')).toEqual([false, false]);
        expect(sessionOf(page.chat)!.can('r').retry).toBe(true);
    });

    it('nothing is held by one the person has gone past', async () => {
        const page = await chatPage({ kept: false });
        page.config.setBubbleActions({ retry: true });
        for (const message of thread('awaiting-approval')) page.viewport.appendMessage(message);
        page.viewport.appendMessage({ id: 'u2', role: 'user', content: 'never mind', timestamp: 3 });
        await settle();
        expect(page.viewport.hasAttribute('data-busy')).toBe(false);
    });

    it('in a framework’s chat too, whose list the app writes', async () => {
        const page = await chatPage({ kept: false, id: 'elsewhere' });
        const el = document.createElement('div');
        el.setAttribute('data-aparte-chat', '');
        const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
        viewport.setAttribute('framework-managed', '');
        (el as unknown as { viewport: unknown }).viewport = viewport;
        el.append(viewport);
        document.body.append(el);
        let list: AparteMessage[] = [];
        const host = new AparteChatHost({
            hostId: 'w', host: el, viewport, setMessages: (next: AparteMessage[]) => { list = next; }, getMessages: () => list, afterRender: (run: () => void) => { queueMicrotask(run); },
        } as never, { config: page.config });
        const unbind = host.bind();
        // The list a framework hands on, then what a wrapper calls once it is drawn.
        list = thread('awaiting-approval').slice(0, 1);
        host.syncBubbles();
        list = thread('awaiting-approval');
        host.syncBubbles();
        await settle();
        expect(viewport.hasAttribute('data-busy')).toBe(true);
        list = thread('resolved');
        host.syncBubbles();
        await settle();
        expect(viewport.hasAttribute('data-busy')).toBe(false);
        unbind();
    });

    it('not in a list given back after a reload: nobody is there to answer, so Retry is what it takes', async () => {
        const page = await chatPage({ kept: false, id: 'saved' });
        const store = chatStoreNear(page.chat)!;
        store.adopt(thread('awaiting-approval'));
        expect(sessionOf(page.chat)!.can('r').retry).toBe(true);
        expect(store.asks).toBe(false);
    });

    it('nor can code go to another version of it', async () => {
        const page = await chatPage({ kept: false });
        for (const message of thread('awaiting-approval')) page.viewport.appendMessage(message);
        page.viewport.addSiblingOf('r', { id: 'r2', role: 'assistant', content: 'another', timestamp: 3, status: 'completed' });
        page.viewport.navigateBranch('r2', 'prev');
        const session = sessionOf(page.chat)!;
        expect(session.switchVersion('r', 'next')).toBe(false);
        page.viewport.updateSegment('r', 's1', { status: 'resolved' } as never);
        expect(session.switchVersion('r', 'next')).toBe(true);
    });
});
