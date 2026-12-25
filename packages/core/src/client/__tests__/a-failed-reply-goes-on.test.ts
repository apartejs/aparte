/** @vitest-environment jsdom */
/**
 * A reply that failed after its tools had worked goes on from there, in the same bubble: the work is not
 * done again, and nobody has to write "continue".
 */
import { afterEach, expect, it, vi } from 'vitest';
import { settle } from '../../conversations/__tests__/saved-pages.js';
import { sessionOf } from '../session-of.js';
import { chatPage, closePages, said } from './chat-page.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });
const refuse = (status: number) => Object.assign(new Error('no'), { status });

async function failed(status = 503) {
    const page = await chatPage({ client: { maxRetries: 0 } });
    page.config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} } }, async (call) => { page.ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; });
    const transport = page.config.getTransport();
    let down = 0;
    page.config.setTransport({ chat: (...args: Parameters<typeof transport.chat>) => (down-- > 0 ? Promise.reject(refuse(status)) : transport.chat(...args)) } as never);
    const reply = await page.send('buy');
    reply.say('One moment. ');
    reply.tool('c1');
    down = 1;
    reply.end();
    await vi.waitFor(() => expect(page.viewport.getMessages().at(-1)!.status).toBe('error'));
    await settle();
    const button = (): HTMLButtonElement | null => page.chat.querySelector('[data-action="continue"] button');
    return { page, button, id: page.viewport.getMessages().at(-1)!.id };
}

it('Continue asks for the next step: the error goes, the tool is not run again, one reply', async () => {
    const { page, button, id } = await failed();
    expect(sessionOf(page.chat)!.can(id).continue).toBe(true);
    button()!.click();
    await vi.waitFor(() => expect(page.replies).toHaveLength(2));
    expect(page.requests[1]!.messages.map((m) => [m.role, m.toolCalls?.map((c) => c.name) ?? m.content])).toEqual([['user', 'buy'], ['assistant', ['pay']], ['tool', 'paid']]);
    expect(page.viewport.getMessages().at(-1)!.segments!.some((s) => s.type === 'error')).toBe(false);
    page.replies[1]!.say('Done.');
    page.replies[1]!.end();
    await settle(30);
    expect(page.ran).toEqual(['c1']);
    expect(page.viewport.getMessages()).toHaveLength(2);
    expect(said(page.viewport.getMessages()).at(-1)).toBe('One moment. Done.');
    expect(page.viewport.getMessages().at(-1)).toMatchObject({ id, status: 'completed' });
    expect(button()).toBeNull();
});

it('not where the same request would be refused again', async () => {
    const { page, button, id } = await failed(400);
    expect(button()).toBeNull();
    expect(sessionOf(page.chat)!.can(id).continue).toBe(false);
});

it('nor where the replies come from a server: the page has no step to ask for, a provider registered or not', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => { /* the developer's */ });
    const page = await chatPage({ client: { streamRunner: (async ({ emitter }: { emitter(event: object): void }) => {
        for (const event of [{ type: 'run-start' }, { type: 'turn-start' }, { type: 'tool-start', toolCallId: 'c1', name: 'pay', input: {} }, { type: 'tool-resolved', toolCallId: 'c1', result: 'paid' }]) emitter(event);
        throw refuse(503);
    }) as never } });
    page.chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, detail: { content: 'hi', targetId: 'a' } }));
    await vi.waitFor(() => expect(page.viewport.getMessages().at(-1)!.status).toBe('error'));
    await settle();
    expect(page.chat.querySelector('[data-action="continue"]')).toBeNull();
    expect(sessionOf(page.chat)!.can(page.viewport.getMessages().at(-1)!.id).continue).toBe(false);
});

it('nor under a reply that failed with nothing done: Retry is what it takes', async () => {
    const page = await chatPage({ client: { maxRetries: 0 } });
    page.config.setTransport({ chat: () => Promise.reject(refuse(503)) } as never);
    page.chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, detail: { content: 'hi', targetId: 'a' } }));
    await vi.waitFor(() => expect(page.viewport.getMessages().at(-1)!.status).toBe('error'));
    expect(page.chat.querySelector('[data-action="continue"]')).toBeNull();
});
