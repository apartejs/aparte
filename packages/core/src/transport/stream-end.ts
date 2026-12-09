/**
 * How a server says its NDJSON stream ends.
 *
 * A connection that drops reads, in the browser, exactly like a stream that ended: the body
 * closes. Only the server knows which it meant to send, so it says so in a response header,
 * `Aparte-Stream-End`, a list of tokens separated by `;`. The one token read today is `done`:
 * "this stream always ends with a `done` line", which lets `AparteBackendTransport` read a
 * close without that line as the cut it is. A server that sends no header is read as before,
 * a close being an end, because a backend written before this header has no other way to end.
 *
 * `createAparteChatHandler` sends it. A route of your own sends it once every stream it writes
 * ends with `done` (or an `error` line), and a page on another origin needs it named in the
 * host's `Access-Control-Expose-Headers`.
 */
export const APARTE_STREAM_END_HEADER = 'Aparte-Stream-End';

/** Whether a header value carries the `done` token: tokens separated by `;`, case and spaces ignored. */
export function announcesDone(value: string | null | undefined): boolean {
    return (value ?? '').split(';').some((token) => token.trim().toLowerCase() === 'done');
}
