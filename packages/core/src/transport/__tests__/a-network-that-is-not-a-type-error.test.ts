/**
 * The network fails in the words of whatever runs the request. A browser's `fetch` rejects a
 * `TypeError`; `expo/fetch`, on a phone, rejects a plain `Error`, for a lost network and for a stop
 * alike. Both transports read them as what they are.
 *
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AparteLogicConfig } from '../../config/logic-config.js';
import { createChatSession } from '../../session/create-chat-session.js';
import type { AparteChatSession } from '../../types/session.js';
import type { AparteErrorSegment } from '../../types/segments.js';
import { AparteBackendTransport } from '../backend-transport.js';
import { AparteDirectTransport } from '../direct-transport.js';

type Given = (url: string, init: { signal?: AbortSignal }) => Promise<Response>;

const transports = {
    direct: (fetch: Given) => new AparteDirectTransport({ byok: true, fetch: fetch as never }),
    backend: (fetch: Given) => new AparteBackendTransport({ endpoint: 'https://app.test/api/chat', fetch: fetch as never }),
};

function chatOn(kind: keyof typeof transports, fetch: Given): AparteChatSession {
    const config = new AparteLogicConfig();
    config.registerAIProvider({
        id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }],
        defaultEndpoint: 'https://vendor.test/v1', authHeaders: () => ({}),
        buildRequest: () => ({ path: '/chat', body: {} }), parseStream: () => new ReadableStream(),
    } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.setTransport(transports[kind](fetch));
    // One request a turn: a lost network is asked again, after 1 s and 4 s.
    return createChatSession({ config, maxRetries: 0 });
}
const codeOf = (session: AparteChatSession): string | undefined =>
    (session.getMessages().at(-1)?.segments?.find((s) => s.type === 'error') as AparteErrorSegment | undefined)?.code;

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); });

describe.each(['direct', 'backend'] as const)('the %s transport', (kind) => {
    it("a phone's fetch that rejects a plain Error: the network", async () => {
        const session = chatOn(kind, async () => { throw new Error('fetch failed: Could not connect to the server.'); });
        await session.send('hi');
        expect(codeOf(session)).toBe('NET_ERROR');
    });

    it('the same rejection after a stop: a stop, no error', async () => {
        const session = chatOn(kind, (_url, { signal }) => new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(new Error('fetch failed: The operation was canceled.')));
        }));
        const turn = session.send('hi');
        await vi.waitFor(() => expect(session.getSnapshot().runningId).not.toBeNull());
        await new Promise((r) => { setTimeout(r, 5); });
        session.stop();
        await turn;
        expect(session.getMessages().at(-1)).toMatchObject({ role: 'assistant', interrupted: 'user' });
        expect(codeOf(session)).toBeUndefined();
    });

    it('what the rejection says about itself still comes first', async () => {
        const slow = Object.assign(new Error('signal timed out'), { name: 'TimeoutError' });
        const refused = Object.assign(new Error('not signed in'), { status: 401 });
        const bug = new TypeError("Cannot read properties of undefined (reading 'token')");
        // A status no code stands for is an answer all the same, and a mistake in the app's `fetch` is not the network.
        const nowhere = Object.assign(new Error('no such model'), { status: 404 });
        const typo = new RangeError('Invalid array length');
        for (const [thrown, code] of [
            [slow, 'NET_TIMEOUT'], [refused, 'CONFIG_INVALID_KEY'], [bug, 'UNKNOWN_ERROR'], [nowhere, 'UNKNOWN_ERROR'], [typo, 'UNKNOWN_ERROR'],
        ] as const) {
            const session = chatOn(kind, async () => { throw thrown; });
            await session.send('hi');
            expect(codeOf(session)).toBe(code);
        }
    });
});
