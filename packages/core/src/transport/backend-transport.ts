import type { AparteChatRequest, AparteChatResponse, AparteStreamEventMap } from '../types/chat.js';
import type { AparteAIProvider } from '../types/model-provider.js';
import type { AparteTransport, AparteTransportContext } from './types.js';
import { vendorError, withSources } from './types.js';
import { parseAparteEventStream } from '../parsers/index.js';
import { jsonHeaders } from './json-headers.js';
import { APARTE_STREAM_END_HEADER, announcesDone } from './stream-end.js';

export interface BackendTransportOptions {
    /** Your backend chat endpoint, e.g. `/api/chat`. */
    endpoint: string;
    /**
     * Extra headers to send with each request. A session cookie rides along
     * automatically only for a SAME-ORIGIN `endpoint` — the request uses fetch's
     * default `credentials: 'same-origin'`, so a cross-origin endpoint sends no
     * cookie; authenticate it with a header here instead.
     */
    headers?: Record<string, string>;
    /**
     * Override how the request is serialised to your backend. Default body is
     * `{ providerId, request }`. Return any JSON-serialisable value.
     */
    buildBody?: (request: AparteChatRequest, providerId: string) => unknown;
    /**
     * The `fetch` that carries the request: a proxied one on a server, one that streams on a
     * mobile runtime whose own does not. Called as a plain function.
     * @default the global `fetch`, read at each request
     */
    fetch?: typeof fetch;
}

/**
 * Backend-proxied transport — RECOMMENDED for production.
 *
 * POSTs `{ providerId, request }` to YOUR endpoint. The backend resolves the API
 * key server-side, calls the vendor, runs the vendor parser **server-side**, and
 * streams back already-normalized `AparteStreamEvent`s as NDJSON (one JSON object
 * per line). The key never reaches the browser and — unlike a raw proxy — the
 * client stays fully vendor-agnostic (it never runs the vendor's `parseStream`,
 * so switching the server-side provider needs no client change). Non-streaming
 * requests get a JSON `{ text }` reply.
 *
 * This is NOT the Vercel AI SDK Data Stream Protocol; the wire format is a plain
 * NDJSON of `AparteStreamEvent` (see `parseAparteEventStream`).
 *
 * The matching `/api/chat` handler ships as a real, framework-free function —
 * {@link createAparteChatHandler} (Web `fetch` API, same `@aparte/*` adapters run
 * server-side, key held server-side). Drop it into a Next.js route handler,
 * Deno, Bun, or a Worker rather than hand-rolling one.
 *
 * The page still registers a provider under each id the route knows: the client
 * reads a model's capabilities from it and refuses to send to an id it does not
 * have. Nothing of that provider runs in the page — no request is built from it and
 * its `chat()` is never called — so the keyless adapter is enough, or, for an id no
 * client package exists for, a stub:
 *
 * @example
 * aparteGlobalConfig.registerAIProvider({
 *     id: 'internal',
 *     getMetadata: () => ({ id: 'internal', name: 'Internal' }),
 *     getModels: () => [{ id: 'house-model', name: 'House model', capabilities: ['streaming', 'function_calling'] }],
 *     chat: () => { throw new Error('runs on the server'); },
 * });
 */
export class AparteBackendTransport implements AparteTransport {
    constructor(private readonly options: BackendTransportOptions) {}

    async chat(
        _provider: AparteAIProvider,
        request: AparteChatRequest,
        _auth: string | Record<string, string> | undefined,
        ctx: AparteTransportContext,
    ): Promise<AparteChatResponse> {
        // The backend owns the vendor mapping + key, so no client-side format
        // adapter is required — only the providerId, so it knows which vendor to call.
        const body = this.options.buildBody
            ? this.options.buildBody(request, ctx.providerId)
            : { providerId: ctx.providerId, request };

        // Never `this.options.fetch(...)`: a browser's own refuses to be called as a method.
        const doFetch = this.options.fetch ?? fetch;
        const response = await doFetch(this.options.endpoint, {
            method: 'POST',
            headers: jsonHeaders(this.options.headers),
            body: JSON.stringify(body),
            signal: ctx.signal,
        });

        if (!response.ok) {
            throw await vendorError(response, 'Backend HTTP');
        }

        if (request.stream === false) {
            const json = await response.json();
            const text = (json as { text?: unknown })?.text;
            if (typeof text !== 'string') return typeof json === 'string' ? json : JSON.stringify(json);
            const { sources, citations } = json as Partial<AparteStreamEventMap['sources']>;
            return withSources(text, Array.isArray(sources) ? { sources, ...(Array.isArray(citations) ? { citations } : {}) } : undefined);
        }
        if (!response.body) {
            throw new Error('Backend returned no response body for a streaming request.');
        }
        // A server that says its stream always ends with `done` has a close without it read as a cut.
        return parseAparteEventStream(response.body, { strictEnd: announcesDone(response.headers.get(APARTE_STREAM_END_HEADER)) });
    }
}
