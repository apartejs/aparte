/**
 * `continue`: how this endpoint is asked to carry on a reply cut off. `'prefill'` sends the reply
 * so far as the last message, an assistant one; `{ prompt }` sends it, then the app's own words
 * as a user message. Left out, the provider declares no `continueRequest`, so no Continue shows.
 */
import { describe, it, expect } from 'vitest';
import type { AparteChatRequest } from '@aparte/core';
import { createOpenAICompatProvider } from '../index';

const request: AparteChatRequest = {
    modelId: 'm',
    stream: true,
    messages: [{ role: 'user', content: 'Tell me a story' }],
};
const base = { id: 'local', baseURL: 'http://localhost:1234/v1' };
const sent = (built: AparteChatRequest | null | undefined) => {
    const provider = createOpenAICompatProvider(base);
    return (provider.buildRequest(built!).body as { messages: unknown[] }).messages;
};

describe('continuing a reply cut off', () => {
    it('is not offered unless the app says how its endpoint is asked', () => {
        expect(createOpenAICompatProvider(base).continueRequest).toBeUndefined();
    });

    it("'prefill' sends the reply so far as the last message, which the model carries on", () => {
        const provider = createOpenAICompatProvider({ ...base, continue: 'prefill' });
        expect(sent(provider.continueRequest!(request, 'Once upon a'))).toEqual([
            { role: 'user', content: 'Tell me a story' },
            { role: 'assistant', content: 'Once upon a' },
        ]);
    });

    it('a prompt follows the reply so far, in the words the app chose', () => {
        const provider = createOpenAICompatProvider({ ...base, continue: { prompt: 'Carry on from where you stopped.' } });
        expect(sent(provider.continueRequest!(request, 'Once upon a'))).toEqual([
            { role: 'user', content: 'Tell me a story' },
            { role: 'assistant', content: 'Once upon a' },
            { role: 'user', content: 'Carry on from where you stopped.' },
        ]);
    });

    it('leaves the rest of the request as it was', () => {
        const provider = createOpenAICompatProvider({ ...base, continue: 'prefill' });
        const continued = provider.continueRequest!({ ...request, temperature: 0.2 }, 'Once upon a');
        expect(continued).toMatchObject({ modelId: 'm', stream: true, temperature: 0.2 });
        expect(request.messages).toHaveLength(1);
    });

    it('has nothing to carry on in a reply cut before its first word', () => {
        const provider = createOpenAICompatProvider({ ...base, continue: 'prefill' });
        expect(provider.continueRequest!(request, '  ')).toBeNull();
    });
});
