/** What `createAgentStreamRunner` posts, and what it says of a route that does not answer. */
import { describe, expect, it, vi } from 'vitest';
import { createAgentStreamRunner } from '../agent-runner.js';
import type { AparteStreamRunOptions } from '../run-events.js';

const ndjson = (...lines: object[]): Response => new Response(lines.map((l) => JSON.stringify(l)).join('\n') + '\n', { headers: { 'content-type': 'application/x-ndjson' } });
const run = (over: Partial<AparteStreamRunOptions> = {}): AparteStreamRunOptions => ({
    messageId: 'r', baseRequest: { modelId: 'm', messages: [] }, emitter: () => { /* not read here */ }, signal: new AbortController().signal, ...over,
} as unknown as AparteStreamRunOptions);
type Post = { url: string; init: RequestInit & { body: string } };
function route(answer: () => Response) {
    const posts: Post[] = [];
    return { posts, fetch: vi.fn(async (url: unknown, init: unknown) => { posts.push({ url: String(url), init: init as Post['init'] }); return answer(); }) as unknown as typeof fetch };
}

describe('the request', () => {
    it('goes where the turn says, with fresh headers and the page’s cookies', async () => {
        const { posts, fetch } = route(() => ndjson({ type: 'run-done' }));
        await createAgentStreamRunner({ endpoint: (o) => `/agent/${o.conversationId}`, headers: async () => ({ authorization: 'Bearer fresh' }), credentials: 'include', fetch })(run({ conversationId: 'c7', providerId: 'p' }));
        expect(posts[0]!.url).toBe('/agent/c7');
        expect(new Headers(posts[0]!.init.headers).get('authorization')).toBe('Bearer fresh');
        expect(posts[0]!.init.credentials).toBe('include');
        expect(JSON.parse(posts[0]!.init.body)).toMatchObject({ v: 1, providerId: 'p', conversationId: 'c7', clientTools: [] });
    });

    it('says nothing it does not know: no provider, no conversation, no ticket', async () => {
        const { posts, fetch } = route(() => ndjson({ type: 'run-done' }));
        await createAgentStreamRunner({ endpoint: '/agent', fetch })(run());
        expect(Object.keys(JSON.parse(posts[0]!.init.body) as object).sort()).toEqual(['clientTools', 'messageId', 'request', 'v']);
        await createAgentStreamRunner({ endpoint: '/agent', fetch })(run({ deferral: { token: 'T' } } as never));
        expect(JSON.parse(posts[1]!.init.body)).toMatchObject({ resume: { ticket: 'T', outcomes: {} } });
    });
});

describe('a route that fails', () => {
    it.each([
        ['with a sentence of its own', () => new Response(JSON.stringify({ error: { message: 'Quota used up.' } }), { status: 429 }), 'Quota used up.', 'USAGE_RATE_LIMIT'],
        ['with a page of HTML', () => new Response('<html>', { status: 502 }), 'The agent endpoint answered HTTP 502.', 'PROVIDER_ERROR'],
        ['with JSON that says nothing', () => new Response('{}', { status: 404 }), 'The agent endpoint answered HTTP 404.', 'PROVIDER_ERROR'],
        ['in the middle, with a code of ours', () => ndjson({ type: 'run-error', message: 'Too long.', code: 'USAGE_CONTEXT_EXCEEDED' }), 'Too long.', 'USAGE_CONTEXT_EXCEEDED'],
        ['in the middle, with nothing to say', () => ndjson({ type: 'run-error' }), 'The agent run failed.', 'PROVIDER_ERROR'],
    ] as const)('%s', async (_how, answer, message, code) => {
        const { fetch } = route(answer);
        await expect(createAgentStreamRunner({ endpoint: '/agent', fetch })(run())).rejects.toMatchObject({ message, code });
    });
});
