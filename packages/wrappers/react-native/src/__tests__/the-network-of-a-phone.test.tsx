/** `expo/fetch` fails in its own words: a plain `Error`, for a lost network and for a stop alike. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AparteDirectTransport, AparteLogicConfig, createChatSession, type AparteChatSession, type AparteErrorSegment } from '@aparte/core/logic';
import { createOpenAICompatProvider } from '@aparte/provider-openai-compat';
import { AparteChat } from '../index.js';
import { W, press, say } from './harness.js';

declare const TextEncoder: { new(): { encode(text: string): Uint8Array } };
type Fetch = (url: string, init: { signal?: AbortSignal }) => Promise<unknown>;
const piece = (text: string): Uint8Array => new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
const body = (...steps: (() => Uint8Array | null)[]): unknown => ({
    ok: true, status: 200, headers: { get: () => 'text/event-stream' },
    body: { getReader: () => ({
        read: async () => {
            const value = steps.shift()?.();
            return value ? { done: false, value } : { done: true, value: undefined };
        },
        cancel: async () => undefined, releaseLock: () => undefined,
    }) },
});
async function chatOn(fetch: Fetch): Promise<AparteChatSession> {
    const config = new AparteLogicConfig();
    config.registerAIProvider(createOpenAICompatProvider({ id: 'p', name: 'p', baseURL: 'https://model.test/v1', models: [{ id: 'm', name: 'm' }] } as Parameters<typeof createOpenAICompatProvider>[0]));
    config.setTransport(new AparteDirectTransport({ byok: true, fetch: fetch as never }));
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    const session = createChatSession({ config });
    await render(<AparteChat session={session} />);
    return session;
}
const codeOf = (session: AparteChatSession): string | undefined =>
    (session.getMessages().at(-1)!.segments!.find(({ type }) => type === 'error') as AparteErrorSegment | undefined)?.code;
/** The same sentence whatever the network did, and a way to try again. */
async function unreachable(session: AparteChatSession): Promise<void> {
    expect(await screen.findByRole('alert')).toHaveTextContent(session.config.t('errorUnreachable'));
    expect(codeOf(session)).toBe('NET_ERROR');
    expect(session.can(session.getMessages().at(-1)!.id).retry).toBe(true);
    expect(await screen.findByLabelText(W.retry)).toBeOnTheScreen();
}

let warn: jest.SpyInstance;
beforeEach(() => { warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => { warn.mockRestore(); });

test('stop before the headers: a plain Error, and it is still a stop', async () => {
    const session = await chatOn((_url, { signal }) => new Promise((_resolve, reject) => { signal!.addEventListener('abort', () => reject(new Error('fetch failed: The operation was canceled.'))); }));
    await say('hi');
    await press(W.stopButton);
    await screen.findByLabelText(W.sendButton);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(W.toolStopped)).toBeOnTheScreen();
    expect(session.getMessages().at(-1)).toMatchObject({ interrupted: 'user' });
});

test('the network goes in the middle: what came stays', async () => {
    const session = await chatOn(async () => body(() => piece('Half. '), () => { throw new Error('fetch failed: The network connection was lost.'); }));
    await say('hi');
    await unreachable(session);
    expect(screen.getByText('Half.')).toBeOnTheScreen();
});

test('the text stops with no end mark: what came stays', async () => {
    const session = await chatOn(async () => body(() => piece('Half. ')));
    await say('hi');
    await unreachable(session);
    expect(screen.getByText('Half.')).toBeOnTheScreen();
});

test('nobody answers, then somebody does', async () => {
    let up = false;
    const session = await chatOn(async () => {
        if (!up) throw new Error('fetch failed: Could not connect to the server.');
        return body(() => piece('Here.'), () => new TextEncoder().encode('data: [DONE]\n\n'));
    });
    await say('hi');
    await unreachable(session);
    up = true;
    await fireEvent.press(screen.getByLabelText(W.retry));
    await screen.findByText('Here.');
    await waitFor(() => expect(session.getSnapshot().status).toBe('idle'));
});
