import { AparteError, AparteErrorCode } from '../types/errors.js';

/**
 * Send a turn's request, and name a request that got no answer.
 *
 * A browser's `fetch` rejects a lost network with a `TypeError` that `AparteError.from` knows. A
 * phone's rejects a plain `Error` in its own words: here, where nothing but the request can fail, it
 * is the network all the same. What the rejection says about itself (a timeout, a status) comes
 * first, and two are handed on as they are: a stop, and a `TypeError` that does not speak of the
 * network, which is a bug in the `fetch` an app gave.
 */
export async function sendRequest(given: typeof fetch | undefined, url: string, init: NonNullable<Parameters<typeof fetch>[1]>): Promise<Response> {
    // Never `options.fetch(...)`: a browser's own refuses to be called as a method.
    const doFetch = given ?? fetch;
    try {
        return await doFetch(url, init);
    } catch (error) {
        if (init.signal?.aborted || (error as { name?: unknown } | null | undefined)?.name === 'AbortError') throw error;
        const named = AparteError.from(error);
        if (named.code !== AparteErrorCode.UNKNOWN_ERROR || error instanceof TypeError) throw error;
        throw AparteError.from(error, AparteErrorCode.NET_ERROR);
    }
}
