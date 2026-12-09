/**
 * Aparte event stream parser — the wire format for the backend path.
 *
 * A backend that keeps the API key server-side runs the vendor's own parser
 * server-side and streams back **already-normalized `AparteStreamEvent`s, one JSON
 * object per line (NDJSON)**. This parser turns that NDJSON byte stream back
 * into a `ReadableStream<AparteStreamEvent>`, so the client stays fully
 * vendor-agnostic on the backend path (it never needs the vendor-specific
 * `parseStream`). See `transport/backend-transport.ts`.
 */

import type { AparteStreamEvent } from '../types/index.js';
import { AparteErrorCode } from '../types/errors.js';
import { readNdjson } from '../utils/ndjson.js';

export interface ParseAparteEventStreamOptions {
    /**
     * The server said its stream always ends with a `done` line (`Aparte-Stream-End: done`,
     * which `AparteBackendTransport` reads): a close without one, and without an `error` line,
     * is then a cut, reported as `NET_ERROR`. Off, a close is an end, as a backend that never
     * announced anything has always been read.
     */
    strictEnd?: boolean;
}

export function parseAparteEventStream(
    stream: ReadableStream<Uint8Array>,
    options: ParseAparteEventStreamOptions = {},
): ReadableStream<AparteStreamEvent> {
    return new ReadableStream<AparteStreamEvent>({
        async start(controller) {
            let sawDone = false;
            let sawError = false;
            try {
                for await (const event of readNdjson<AparteStreamEvent>(stream)) {
                    controller.enqueue(event);
                    if (event.type === 'done') sawDone = true;
                    if (event.type === 'error') sawError = true;
                }
                if (sawDone) return;
                if (!options.strictEnd) {
                    // A server that closed without its `done` line still ended the reply.
                    controller.enqueue({ type: 'done' });
                } else if (!sawError) {
                    controller.enqueue({ type: 'error', message: 'The connection closed before the reply ended.', code: AparteErrorCode.NET_ERROR });
                }
            } catch (err) {
                // The body stopped reading: the connection, whatever the browser calls it
                // ("network error", "terminated", "Load failed"). A Stop aborts the same read,
                // and is not the network.
                const aborted = (err as { name?: string } | undefined)?.name === 'AbortError';
                controller.enqueue({
                    type: 'error',
                    message: (err as Error)?.message ?? 'Stream error',
                    ...(aborted ? {} : { code: AparteErrorCode.NET_ERROR }),
                });
            } finally {
                controller.close();
            }
        },
    });
}
