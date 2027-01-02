import type { AparteChatRequest } from '../types/chat.js';
import type { AparteAIProvider } from '../types/model-provider.js';
import { AparteErrorCode } from '../types/errors.js';
import { isFormatAdapter } from './types.js';
import { refuseUnsafeRequest } from './request-guard.js';
import { APARTE_STREAM_END_HEADER } from './stream-end.js';

export interface AparteChatHandlerOptions {
    /**
     * Your server-side format adapters, keyed by the `providerId` the client
     * sends. The same adapters as the browser (`@aparte/provider-*`), running here
     * so the vendor key never leaves the server.
     */
    providers: Record<string, AparteAIProvider>;
    /**
     * Gate run on EVERY request before any work. **Required.**
     *
     * This endpoint spends your server-held vendor key, so leaving it open means
     * anyone who finds the URL spends your money. Requiring it turns forgetting it
     * into a compile error.
     *
     * Return `false` to reject with 401, a `Response` to reject with your own
     * status/body (e.g. 403 + a message), or `true` to proceed. Reads
     * cookies/headers via `req`.
     *
     * A deliberately open endpoint is still possible — `authorize: () => true` —
     * but then it is a line someone wrote on purpose.
     */
    authorize: (req: Request) => boolean | Response | Promise<boolean | Response>;
    /**
     * Resolve the vendor API key for a providerId — from env / a secret store.
     * Runs server-side only. Return `undefined` for keyless/local providers.
     */
    resolveKey?: (providerId: string) => string | undefined | Promise<string | undefined>;
    /**
     * The `fetch` that calls the vendor. Defaults to the global `fetch`
     * (Node, Deno, Bun, Workers). Override in tests or to add a proxy.
     */
    fetchImpl?: typeof fetch;
    /**
     * The origins whose pages may call this endpoint, as the browser writes them
     * (`'https://app.example.com'`). A request carrying any other `Origin` — a form on
     * another site posting with your visitor's cookie — is refused with 403 before
     * `authorize`. A request with no `Origin` (a server, curl) is left to `authorize`.
     * Off by default; the `application/json` requirement is always on.
     */
    allowedOrigins?: readonly string[];
}

/**
 * Build a framework-free `/api/chat` handler for {@link AparteBackendTransport} — the
 * server counterpart that keeps the key off the client.
 *
 * The returned handler speaks the Web `fetch` API (`Request` → `Response`), so
 * it drops into a Next.js route handler, Deno, Bun, or a Cloudflare Worker
 * unchanged. It reads `{ providerId, request }`, runs the matching format
 * adapter **server-side** (buildRequest → auth → vendor fetch → parseStream),
 * and streams back normalized `AparteStreamEvent`s as NDJSON — the exact wire
 * format `AparteBackendTransport` expects. The vendor key is injected here and never
 * travels to the browser.
 *
 * ```ts
 * // app/api/chat/route.ts (Next.js)
 * import { createAparteChatHandler } from '@aparte/core';
 * import { createOpenAICompatProvider, presets } from '@aparte/provider-openai-compat';
 * export const POST = createAparteChatHandler({
 *   providers: { openai: createOpenAICompatProvider(presets.OPENAI) },
 *   resolveKey: (id) => process.env[`${id.toUpperCase()}_KEY`],
 *   // Required: this route spends your key. Your own session check goes here.
 *   authorize: async (req) => Boolean(await getSession(req)),
 * });
 * ```
 */
export function createAparteChatHandler(
    options: AparteChatHandlerOptions,
): (req: Request) => Promise<Response> {
    const doFetch = options.fetchImpl ?? fetch;

    return async function handler(req: Request): Promise<Response> {
        // Not JSON, or from an origin the host did not list: 415 / 403, before anything
        // runs on the visitor's behalf (a cross-site form cannot send application/json).
        const unsafe = refuseUnsafeRequest(req, options.allowedOrigins);
        if (unsafe) return unsafe;

        // Auth gate: this route spends the server-held key, so reject
        // unauthorized callers before parsing or doing any work. Required by the
        // type — there is no path through here without a verdict.
        const verdict = await options.authorize(req);
        if (verdict instanceof Response) return verdict;
        if (!verdict) return jsonError(401, 'Unauthorized.');

        let providerId: string;
        let request: AparteChatRequest;
        try {
            const parsed = (await req.json()) as { providerId?: unknown; request?: unknown };
            if (typeof parsed?.providerId !== 'string' || !parsed?.request || typeof parsed.request !== 'object') {
                return jsonError(400, 'Body must be { providerId: string, request: AparteChatRequest }.');
            }
            providerId = parsed.providerId;
            request = parsed.request as AparteChatRequest;
        } catch {
            return jsonError(400, 'Invalid JSON body.');
        }

        // The providerId is client-supplied, so index only OWN keys: on a plain
        // object literal `providers["__proto__"]` / `["constructor"]` resolve to a
        // truthy inherited value, which skipped this 400 and answered 500 instead.
        const adapter = Object.hasOwn(options.providers, providerId)
            ? options.providers[providerId]
            : undefined;
        if (!adapter) {
            return jsonError(400, `Unknown providerId "${providerId}". Register it in the handler's providers map.`);
        }
        if (!isFormatAdapter(adapter)) {
            return jsonError(500, `Provider "${providerId}" is not a format adapter (needs buildRequest + parseStream).`);
        }

        const built = adapter.buildRequest(request);
        // Guard against an adapter returning a non-rooted path that could redirect
        // this server-key'd call to another origin (SSRF): require a single-rooted
        // path — never protocol-relative (`//host`) nor an absolute URL.
        if (!built.path.startsWith('/') || built.path.startsWith('//')) {
            return jsonError(500, `Provider "${providerId}" produced a non-rooted request path.`);
        }
        const key = await options.resolveKey?.(providerId);

        let url = `${adapter.defaultEndpoint}${built.path}`;
        const headers: Record<string, string> = { 'Content-Type': 'application/json', ...built.headers };
        if (key && adapter.authHeaders) Object.assign(headers, adapter.authHeaders(key));
        if (key && adapter.authQuery) {
            const qs = new URLSearchParams(adapter.authQuery(key)).toString();
            url += (url.includes('?') ? '&' : '?') + qs;
        }

        let vendor: Response;
        try {
            vendor = await doFetch(url, {
                method: 'POST',
                headers,
                body: JSON.stringify(built.body),
                signal: req.signal, // a client disconnect aborts the vendor call too
            });
        } catch (err) {
            // Same rule as the !vendor.ok block below: the vendor's prose is for
            // the server's logs, never the client's. `authQuery` (Gemini's `?key=`)
            // puts the key in `url`, and a custom `fetchImpl` names the URL in its
            // error text (node-fetch: `request to ${url} failed, reason: ...`).
            console.error('[aparte] vendor request failed', err);
            return jsonError(502, 'Vendor request failed.');
        }

        // A vendor error is SUMMARISED, not relayed byte-for-byte.
        //
        // The verbatim body leaked material a caller has no business seeing: an
        // OpenAI 401 reads `Incorrect API key provided: sk-proj-****abcd`, which
        // hands over the key's prefix, tail and format; other vendors echo org ids
        // and request fragments. Status and machine-readable code/type are enough
        // for a client to react; the vendor's prose is for the server's logs.
        if (!vendor.ok) {
            const raw = await vendor.text().catch(() => '');
            let code: unknown;
            let type: unknown;
            let body: unknown;
            try {
                body = JSON.parse(raw);
                const parsed = body as { error?: { code?: unknown; type?: unknown } };
                code = parsed?.error?.code;
                type = parsed?.error?.type;
            } catch { /* not JSON — nothing to salvage, and nothing to leak */ }
            // Its first words, and never the key: one that echoes the address it was called at gives it back (`authQuery`).
            console.error(`[aparte] the vendor answered HTTP ${vendor.status}`, (key ? raw.replaceAll(key, '[key]') : raw).slice(0, 2000));
            // The adapter's reading of the body travels as the code, in the vendor's place: the
            // client acts on it (an overflowing prompt is compacted and resent) and could not
            // read it from a vendor string it has never heard of. The adapter is third-party
            // code, so a throw there must not turn a clean 4xx into a 500.
            try {
                code = adapter.classifyError?.(vendor.status, body) ?? code;
            } catch { /* an adapter that cannot classify leaves the vendor's own code */ }
            return new Response(
                JSON.stringify({
                    error: {
                        message: `Vendor request failed (HTTP ${vendor.status}).`,
                        ...(typeof code === 'string' ? { code } : {}),
                        ...(typeof type === 'string' ? { type } : {}),
                    },
                }),
                { status: vendor.status, headers: { 'Content-Type': 'application/json' } },
            );
        }

        // Non-streaming: resolve to { text } server-side.
        if (request.stream === false) {
            const json = await vendor.json().catch(() => ({}));
            // An adapter throws for a 200 that carries an error instead of an answer (LM
            // Studio on a context overflow). Its prose stays here, like the vendor's above.
            let text: string;
            try {
                text = typeof adapter.parseText === 'function' ? adapter.parseText(json) : '';
            } catch {
                return jsonError(502, 'The vendor answered with an error.');
            }
            // What it cites rides beside the text, for the transport to put back on the reply.
            // The answer stands without them: a reader of sources that throws costs the list, not the reply.
            let cited: ReturnType<NonNullable<typeof adapter.parseSources>>;
            try {
                cited = typeof adapter.parseSources === 'function' ? adapter.parseSources(json) : undefined;
            } catch {
                cited = undefined;
            }
            return new Response(JSON.stringify(cited ? { text, ...cited } : { text }), {
                headers: { 'Content-Type': 'application/json' },
            });
        }

        if (!vendor.body) {
            return jsonError(502, 'Vendor returned no response body for a streaming request.');
        }

        // Normalize the vendor stream to AparteStreamEvents server-side, re-emit as
        // NDJSON (one JSON object per line) — what parseAparteEventStream reads.
        //
        // Every stream it writes ends with a `done` or an `error` line, and the header says so,
        // so the page can read a connection that drops on the way to it as the cut it is.
        // Whether the VENDOR's stream was cut is the adapter's to say, since it knows the
        // vendor's wire: an adapter that finished cleanly ended the reply, and gets its `done`
        // here if it wrote none; one that reported an error gets nothing after it.
        const events = adapter.parseStream(vendor.body).getReader();
        const encoder = new TextEncoder();
        let ended = false;
        const ndjson = new ReadableStream<Uint8Array>({
            async pull(controller) {
                try {
                    const { done, value } = await events.read();
                    if (done) {
                        if (!ended) controller.enqueue(encoder.encode(JSON.stringify({ type: 'done' }) + '\n'));
                        controller.close();
                        return;
                    }
                    const type = (value as { type?: unknown } | undefined)?.type;
                    if (type === 'done' || type === 'error') ended = true;
                    controller.enqueue(encoder.encode(JSON.stringify(relayable(value)) + '\n'));
                } catch (err) {
                    controller.error(err);
                }
            },
            cancel(reason) {
                // The page went, or its Stop: the vendor's stream is cut with it, and says so by failing. Nobody is left to
                // tell, and a rejection nobody takes ends a Node process.
                events.cancel(reason).catch(() => { /* cut, as asked */ });
            },
        });

        return new Response(ndjson, {
            headers: {
                'Content-Type': 'application/x-ndjson',
                [APARTE_STREAM_END_HEADER]: 'done',
                'Access-Control-Expose-Headers': APARTE_STREAM_END_HEADER,
            },
        });
    };
}

/**
 * An event as the browser may read it. An `error` event the adapter read out of a stream
 * the vendor had already answered 200 carries the vendor's own prose, and the rule on every
 * other path of this handler is that the prose stays here: it can name a URL, an account or
 * the start of a key. The code goes through when it is one of ours, so the page can still tell
 * an overflow from any other failure and compact; everything else is a generic line, and the
 * original is in the server's log.
 */
function relayable(event: unknown): unknown {
    const e = event as { type?: unknown; code?: unknown } | null;
    if (e?.type !== 'error') return event;
    console.error('[aparte] the vendor streamed an error', event);
    const code = typeof e.code === 'string' && (Object.values(AparteErrorCode) as string[]).includes(e.code) ? e.code : undefined;
    return { type: 'error', message: 'The vendor reported an error.', ...(code ? { code } : {}) };
}

function jsonError(status: number, message: string): Response {
    return new Response(JSON.stringify({ error: { message } }), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}
