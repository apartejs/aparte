import type { AparteStreamEvent } from '../types/chat.js';

/**
 * Bridge a `ReadableStream` (what the transport returns) to the
 * `AsyncIterable<AparteStreamEvent>` `runStreamAgent` consumes, cancelling the
 * reader **synchronously** on abort so a user "stop" cuts the in-flight read.
 * Used by `AparteClient` when building `transportCall` for the
 * runner. Mirrors the inline loop's `reader.read()` loop + `reader.cancel()`.
 */
export function readableToAsyncIterable(
    stream: ReadableStream<AparteStreamEvent>,
    signal: AbortSignal,
): AsyncIterable<AparteStreamEvent> {
    return {
        [Symbol.asyncIterator](): AsyncIterator<AparteStreamEvent> {
            const reader = stream.getReader();
            // `cancel()` returns a promise, which REJECTS when the abort already errored
            // the stream (an aborted fetch errors its body first). `try` catches only a
            // synchronous throw — a released reader — so the rejection is caught too, or
            // every Stop at that moment printed an uncaught AbortError.
            const onAbort = () => {
                try { reader.cancel().catch(() => { /* best effort */ }); } catch { /* best effort */ }
            };
            if (signal.aborted) onAbort();
            else signal.addEventListener('abort', onAbort, { once: true });
            return {
                async next(): Promise<IteratorResult<AparteStreamEvent>> {
                    const { done, value } = await reader.read();
                    if (done) return { done: true, value: undefined };
                    return { done: false, value };
                },
                async return(): Promise<IteratorResult<AparteStreamEvent>> {
                    signal.removeEventListener('abort', onAbort);
                    // Cancelled, or the provider's `start()` keeps draining the vendor
                    // body, and the model goes on generating (and billing) after the
                    // runner walked away from a turn — a rejected tool, a turn
                    // limit, a missing handler.
                    //
                    // Never `reader.releaseLock()`, here or anywhere in these packages: in WebKit it runs script
                    // under a lock that its garbage collector asks for again. A collection that falls in that
                    // instant stops the page for good, once in some thousands of replies. Nobody else reads this
                    // stream, and the reader goes with it.
                    try { await reader.cancel(); } catch { /* best effort */ }
                    return { done: true, value: undefined };
                },
            };
        },
    };
}
