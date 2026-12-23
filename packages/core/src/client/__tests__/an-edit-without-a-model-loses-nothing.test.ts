// @vitest-environment jsdom
/**
 * An edit and a retry need a model, like a send. With none chosen, an edit used to change the
 * message and drop its replies before finding out, and a retry left an empty reply waiting for
 * ever; neither said a word. Now an edit changes nothing, and both say what is missing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../components/viewport/aparte-chat-viewport.js';
import '../../components/bubble/aparte-chat-bubble.js';
import '../../components/chat/aparte-chat.js';
import { AparteConfig } from '../../config/aparte-config.js';
import { AparteErrorCode } from '../../types/index.js';
import type { AparteMessage, AparteMessageErrorEventDetail } from '../../types/index.js';
import type { AparteStreamRunOptions } from '../stream-adapter.js';
import { AparteClient, type AparteClientOptions } from '../aparte-client.js';

type Viewport = HTMLElement & {
    setMessages(list: AparteMessage[]): void;
    addSiblingOf(id: string, m: AparteMessage): string | null;
    getMessages(): AparteMessage[];
    navigateBranch(id: string, direction: 'prev' | 'next'): void;
};

let client: AparteClient | null = null;
let failures: AparteMessageErrorEventDetail[] = [];
let warn: ReturnType<typeof vi.spyOn>;
const onError = (e: Event): void => { failures.push((e as CustomEvent<AparteMessageErrorEventDetail>).detail); };

beforeEach(() => {
    failures = [];
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.addEventListener('aparte-message-error', onError);
});
afterEach(() => {
    window.removeEventListener('aparte-message-error', onError);
    client?.stop();
    client = null;
    warn.mockRestore();
    document.body.innerHTML = '';
});

/** One question with two replies, `a1` then `a2`, and a client with no provider. */
async function page(options: AparteClientOptions = {}): Promise<{ thread: Viewport; config: AparteConfig }> {
    const chat = document.createElement('aparte-chat') as HTMLElement & { viewport: Viewport };
    chat.id = 'chat';
    document.body.append(chat);
    await vi.waitFor(() => expect(chat.viewport).toBeTruthy());
    const thread = chat.viewport;
    thread.setMessages([
        { id: 'u1', role: 'user', content: 'old question', timestamp: 1 },
        { id: 'a1', role: 'assistant', content: 'first reply', timestamp: 2 },
    ]);
    thread.addSiblingOf('a1', { id: 'a2', role: 'assistant', content: 'second reply', timestamp: 3 });
    const config = new AparteConfig();
    client = new AparteClient({ config, autoRegister: false, ...options });
    client.start();
    return { thread, config };
}

const act = async (thread: Element, type: string, detail: Record<string, unknown>): Promise<void> => {
    thread.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail: { targetId: 'chat', ...detail } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
};
const toldNoModel = (): number => warn.mock.calls.filter(([said]) => String(said).includes('no model is selected')).length;

describe('with no model chosen', () => {
    it('an edit changes nothing, and says why', async () => {
        const { thread } = await page();
        await act(thread, 'aparte-edit', { messageId: 'u1', content: 'new question' });
        await act(thread, 'aparte-edit', { messageId: 'u1', content: 'new question, again' });

        expect(thread.getMessages().map((m) => [m.id, m.content])).toEqual([['u1', 'old question'], ['a2', 'second reply']]);
        expect(thread.querySelector('[message-id="u1"]')!.textContent).toContain('old question');
        expect(failures.map((f) => f.error.code)).toEqual([AparteErrorCode.CONFIG_NO_PROVIDER, AparteErrorCode.CONFIG_NO_PROVIDER]);
        expect(toldNoModel()).toBe(1);
        // The other reply is still there too.
        thread.navigateBranch('a2', 'prev');
        expect(thread.getMessages().at(-1)!.content).toBe('first reply');
    });

    it('a retry ends on the error, one step away from the reply it left', async () => {
        const { thread } = await page();
        await act(thread, 'aparte-retry', { messageId: 'a2' });

        const tried = thread.getMessages().at(-1)!;
        expect(tried.status).toBe('error');
        expect(tried.segments?.map((s) => s.type)).toEqual(['error']);
        expect(failures).toHaveLength(1);
        expect(failures[0]).toMatchObject({ messageId: tried.id, error: { code: AparteErrorCode.CONFIG_NO_PROVIDER } });
        expect(toldNoModel()).toBe(1);

        thread.navigateBranch(tried.id, 'prev');
        expect(thread.getMessages().at(-1)!.content).toBe('second reply');
    });

    it('nor is a chosen provider the page does not have met with silence', async () => {
        const { thread, config } = await page();
        config.setModelConfig({ defaultProvider: 'gone', defaultModel: 'm' });
        await act(thread, 'aparte-edit', { messageId: 'u1', content: 'new question' });
        await act(thread, 'aparte-retry', { messageId: 'a2' });

        expect(thread.getMessages()[0]!.content).toBe('old question');
        expect(thread.getMessages().at(-1)!.status).toBe('error');
        expect(failures.map((f) => f.error.code)).toEqual([AparteErrorCode.CONFIG_MISSING_KEY, AparteErrorCode.CONFIG_MISSING_KEY]);
    });
});

it('an edit needs no provider in the page when the model runs elsewhere', async () => {
    const runs: AparteStreamRunOptions[] = [];
    const { thread } = await page({
        streamRunner: async (run) => {
            runs.push(run);
            run.emitter({ type: 'run-start' });
            run.emitter({ type: 'run-done' });
            return undefined;
        },
    });
    await act(thread, 'aparte-edit', { messageId: 'u1', content: 'new question' });

    await vi.waitFor(() => expect(runs).toHaveLength(1));
    expect(thread.getMessages()[0]!.content).toBe('new question');
    expect(failures).toEqual([]);
});
