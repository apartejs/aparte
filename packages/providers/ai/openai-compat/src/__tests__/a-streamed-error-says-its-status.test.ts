/**
 * A gateway that has answered 200 already writes the status of a failure in the body (OpenRouter:
 * `{ "error": { "code": 400, … } }`). Read as the same refusal over HTTP is: the chat takes out of the
 * history what is refused, and asks again only for what passes.
 */
import { describe, expect, it } from 'vitest';
import { AparteError, AparteErrorCode } from '@aparte/core';
import { createOpenAICompatProvider, parseOpenAICompatStream, presets } from '../index';

async function streamed(error: unknown): Promise<unknown> {
    const line = `data: ${JSON.stringify({ error })}\n`;
    const reader = parseOpenAICompatStream(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(line)); c.close(); } })).getReader();
    return (await reader.read()).value;
}
/** A 200 that carries the error in place of an answer. */
function whole(error: unknown): unknown {
    try { createOpenAICompatProvider(presets.OPENAI).parseText!({ error }); } catch (thrown) { return AparteError.from(thrown).code; }
    return undefined;
}

describe('the status in the error of a 200', () => {
    it.each([
        [400, AparteErrorCode.USAGE_BAD_REQUEST],
        ['400', AparteErrorCode.USAGE_BAD_REQUEST],
        [413, AparteErrorCode.USAGE_TOO_LARGE],
        [422, AparteErrorCode.USAGE_BAD_REQUEST],
        [429, AparteErrorCode.USAGE_RATE_LIMIT],
        [502, AparteErrorCode.PROVIDER_ERROR],
    ])('%s is %s', async (code, named) => {
        expect(await streamed({ message: 'Provider returned error', code })).toEqual({ type: 'error', message: 'Provider returned error', code: named });
        expect(whole({ message: 'Provider returned error', code })).toBe(named);
    });

    it('an overflow in the words of the server comes first', async () => {
        expect(await streamed({ message: 'prompt is too long', code: 400 })).toMatchObject({ code: AparteErrorCode.USAGE_CONTEXT_EXCEEDED });
    });

    it.each([1301, 404, 'invalid_api_key', '', null, undefined])('%s is no status aparté names: no code', async (code) => {
        expect(await streamed({ message: 'boom', code })).toEqual({ type: 'error', message: 'boom' });
        expect(whole({ message: 'boom', code })).toBe(AparteErrorCode.UNKNOWN_ERROR);
    });
});
