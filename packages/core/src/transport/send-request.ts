import { AparteError } from '../types/errors.js';

/** Send a turn's request. One that got no answer is thrown under the name {@link AparteError.fromFetch} gives it. */
export async function sendRequest(given: typeof fetch | undefined, url: string, init: NonNullable<Parameters<typeof fetch>[1]>): Promise<Response> {
    // Never `options.fetch(...)`: a browser's own refuses to be called as a method.
    const doFetch = given ?? fetch;
    try {
        return await doFetch(url, init);
    } catch (error) {
        throw AparteError.fromFetch(error, init.signal);
    }
}
