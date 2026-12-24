/**
 * What the logic asks of the platform beside the language, and nothing else.
 *
 * `tsconfig.logic.json` compiles `src/logic.ts` and everything it reaches with this file in place
 * of the DOM library, so a name missing here is a name a server, a worker or React Native may not
 * have. Adding one is a decision about where the logic runs, not a fix for a red build. Not
 * published: a consumer's own libraries declare these.
 */

interface AbortSignal {
    readonly aborted: boolean;
    readonly reason?: unknown;
    addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
    removeEventListener(type: 'abort', listener: () => void): void;
}
declare class AbortController {
    readonly signal: AbortSignal;
    abort(reason?: unknown): void;
}

interface ReadableStreamDefaultReader<T> {
    read(): Promise<{ done: true; value?: T } | { done: false; value: T }>;
    cancel(reason?: unknown): Promise<void>;
    releaseLock(): void;
}
interface ReadableStreamDefaultController<T> {
    enqueue(chunk: T): void;
    close(): void;
    error(reason?: unknown): void;
}
declare class ReadableStream<T = unknown> {
    constructor(source: {
        start?(controller: ReadableStreamDefaultController<T>): void | Promise<void>;
        pull?(controller: ReadableStreamDefaultController<T>): void | Promise<void>;
        cancel?(reason?: unknown): void | Promise<void>;
    });
    getReader(): ReadableStreamDefaultReader<T>;
}

interface Headers {
    get(name: string): string | null;
}
interface Request {
    readonly url: string;
}
interface Response {
    readonly ok: boolean;
    readonly status: number;
    readonly headers: Headers;
    readonly body: ReadableStream<Uint8Array> | null;
    arrayBuffer(): Promise<ArrayBuffer>;
    // `any`, as the DOM library has it: the code that reads a body annotates what it expects.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    json(): Promise<any>;
    text(): Promise<string>;
}
type RequestCredentials = 'include' | 'omit' | 'same-origin';
declare function fetch(url: string, init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
    credentials?: RequestCredentials;
}): Promise<Response>;

declare class TextDecoder {
    decode(bytes?: Uint8Array, options?: { stream?: boolean }): string;
}
declare class URLSearchParams {
    constructor(init?: Record<string, string>);
    toString(): string;
}
interface Blob {
    readonly size: number;
    readonly type: string;
}
interface File extends Blob {
    readonly name: string;
}

declare const crypto: { randomUUID?(): string; getRandomValues(bytes: Uint8Array): Uint8Array } | undefined;
declare const navigator: { readonly onLine?: boolean } | undefined;
declare const console: { warn(...data: unknown[]): void; error(...data: unknown[]): void };
/** Asked for only by a file that can hand over its bytes: where there is one, there is this. */
declare function btoa(binary: string): string;
declare function setTimeout(run: () => void, ms?: number): number;
declare function setInterval(run: () => void, ms?: number): number;
declare function clearInterval(id: number | undefined): void;
declare function clearTimeout(id: number | undefined): void;
