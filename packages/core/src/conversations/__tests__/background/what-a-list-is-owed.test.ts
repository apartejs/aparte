// @vitest-environment jsdom
/** A chat whose app keeps its own list, with no branches (a binding without `exportTree`). The store refuses one save. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AparteConversationController, type AparteMessage } from '../../../index.js';
import { closePages, page, tick } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it('what it refused is written when the conversation is left, though nothing changed since', async () => {
    const p = await page();
    const host = document.createElement('div');
    document.body.append(host);
    let list: AparteMessage[] = [];
    const c = new AparteConversationController({
        hostId: 'own', host, getMessages: () => list, setMessages: (m) => { list = m; }, appendMessage: (m) => { list = [...list, m]; }, clearMessages: () => { list = []; },
    }, { manager: p.manager });
    const off = c.bind();
    const say = (type: string, detail: object): void => { host.dispatchEvent(new CustomEvent(type, { detail: { targetId: 'own', ...detail } })); };
    const turn = async (question: string, answer: string): Promise<void> => {
        say('aparte-send', { content: question });
        await tick(5);
        say('aparte-message-start', { messageId: answer });
        list = [...list, { id: answer, role: 'assistant', content: answer, timestamp: 2, status: 'completed' }];
        say('aparte-message-done', { messageId: answer });
        await tick(10);
    };
    await turn('one', 'first');
    const id = c.activeId!;
    const save = p.manager.adapter.save.bind(p.manager.adapter);
    p.manager.adapter.save = async () => { throw new Error('500'); };
    await turn('two', 'second');
    p.manager.adapter.save = save;
    await c.setConversationId(null);
    await tick(20);
    off();
    expect(p.saved(id)).toEqual(['u:one', 'a:first', 'u:two', 'a:second']);
});
