import { describe, it, expect, vi, afterEach } from 'vitest';
import { AparteClient } from '../aparte-client.js';
import { turnHarness, type TurnHarness, type TurnHarnessOptions } from '../../__tests__/turn-harness.js';
import { AparteConfig } from '../../config/index.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteChatMessage, AparteMessage } from '../../types/index.js';

// jsdom has no object URLs; the echoed bubble of a send with files makes one.
if (typeof URL.createObjectURL !== 'function') Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} });

const tick = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

const harnesses: TurnHarness[] = [];
const added: HTMLElement[] = [];
afterEach(() => {
    while (harnesses.length) harnesses.pop()!.dispose();
    while (added.length) added.pop()!.remove();
});

/** A chat of its own, driven to the end of a turn; disposed after the test. */
function open(options?: TurnHarnessOptions): TurnHarness {
    const harness = turnHarness(options);
    harnesses.push(harness);
    return harness;
}

/** An element added to the page, removed after the test. */
function place<T extends HTMLElement>(el: T): T {
    document.body.appendChild(el);
    added.push(el);
    return el;
}

/** A chat with one exchange, its methods watched: what a retry or an edit does to it. */
function chatWithExchange(id: string): any {
    const target: any = document.createElement('div');
    target.id = id;
    target.getMessages = () => [
        { id: 'u1', role: 'user', content: 'hi', timestamp: 1 },
        { id: 'a1', role: 'assistant', content: 'hello', timestamp: 2 },
    ];
    target.addSiblingOf = vi.fn((_existingId: string, msg: any) => msg.id);
    target.appendMessage = vi.fn();
    target.updateMessage = vi.fn();
    target.truncateResponsesAfter = vi.fn();
    return place(target);
}

/** A config whose one model answers with nothing, and the requests that reached it. */
function answering(requests: unknown[] = []): AparteConfig {
    const config = new AparteConfig();
    config.registerAIProvider({
        id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }), getModels: () => [{ id: 'm', name: 'M' }],
        chat: async () => '',
    } as never);
    config.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
    config.setTransport({
        chat: (_p: unknown, request: unknown) => {
            requests.push(request);
            return new ReadableStream({ start: (out) => out.close() });
        },
    } as never);
    return config;
}

/**
 * AparteClient tests
 *
 * Focus: public API surface — abort(), start/stop lifecycle, maxTurns option,
 * and the aparte-abort window event bridge.
 * The agent loop is not tested here; integration tests for that live in
 * higher-level packages.
 */

describe('AparteClient', () => {
    let client: AparteClient;

    afterEach(() => {
        client?.stop();
        vi.restoreAllMocks();
    });

    // ─── construction ──────────────────────────────────────────────────────

    describe('constructor', () => {
        it('instantiates with no options', () => {
            client = new AparteClient({ autoRegister: false });
            expect(client).toBeDefined();
        });

        it('accepts maxTurns option without error', () => {
            client = new AparteClient({ autoRegister: false, maxTurns: 5 });
            expect(client).toBeDefined();
        });

        it('accepts targetResolver option without error', () => {
            client = new AparteClient({
                autoRegister: false,
                targetResolver: () => null
            });
            expect(client).toBeDefined();
        });
    });

    // ─── start / stop ──────────────────────────────────────────────────────

    describe('start()', () => {
        it('adds aparte-send listener on window', () => {
            const spy = vi.spyOn(window, 'addEventListener');
            client = new AparteClient({ autoRegister: false });
            client.start();
            const eventNames = spy.mock.calls.map(c => c[0]);
            expect(eventNames).toContain('aparte-send');
        });

        it('adds aparte-abort listener on window', () => {
            const spy = vi.spyOn(window, 'addEventListener');
            client = new AparteClient({ autoRegister: false });
            client.start();
            const eventNames = spy.mock.calls.map(c => c[0]);
            expect(eventNames).toContain('aparte-abort');
        });

        it('is safe to call start() twice (re-registers listener)', () => {
            // AparteClient uses the same _boundHandler reference, so window.addEventListener
            // with the same function reference deduplicates in real browsers.
            // The test simply verifies no error is thrown.
            client = new AparteClient({ autoRegister: false });
            expect(() => {
                client.start();
                client.start();
            }).not.toThrow();
        });
    });

    describe('stop()', () => {
        it('removes aparte-send listener from window', () => {
            const spy = vi.spyOn(window, 'removeEventListener');
            client = new AparteClient({ autoRegister: false });
            client.start();
            client.stop();
            const eventNames = spy.mock.calls.map(c => c[0]);
            expect(eventNames).toContain('aparte-send');
        });

        it('removes aparte-abort listener from window', () => {
            const spy = vi.spyOn(window, 'removeEventListener');
            client = new AparteClient({ autoRegister: false });
            client.start();
            client.stop();
            const eventNames = spy.mock.calls.map(c => c[0]);
            expect(eventNames).toContain('aparte-abort');
        });
    });

    // ─── abort() ───────────────────────────────────────────────────────────

    describe('abort()', () => {
        it('stops the turn under way', async () => {
            let give!: (key: string) => void;
            const h = open({ keyResolver: () => new Promise<string>((resolve) => { give = resolve; }) });
            const end = h.send('hello');
            await tick();
            h.client.abort();
            give('k');
            expect(await end).toBe('aborted');
            expect(h.requests).toHaveLength(0);
        });

        // The two tests that used to sit here populated a private `Set<AbortController>`
        // by hand and asserted the client drained it — a set nothing in production ever
        // added to. The real cascade (abort → run signal → every tool handler's
        // controller) is pinned in the engine's stream-run and tool-timeout suites.
        it('is a no-op when no turn is in flight', async () => {
            const h = open();
            expect(() => h.client.abort()).not.toThrow();
            expect(await h.send('hello'), 'and the next send answers').toBe('done');
        });
    });

    // ─── aparte-abort window event ───────────────────────────────────────────

    describe('aparte-abort window event', () => {
        it('calls abort() when aparte-abort is dispatched while started', () => {
            client = new AparteClient({ autoRegister: false });
            client.start();
            const spy = vi.spyOn(client, 'abort');

            window.dispatchEvent(new CustomEvent('aparte-abort'));

            expect(spy).toHaveBeenCalledOnce();
        });

        it('does NOT call abort() after stop()', () => {
            client = new AparteClient({ autoRegister: false });
            client.start();
            client.stop();
            const spy = vi.spyOn(client, 'abort');

            window.dispatchEvent(new CustomEvent('aparte-abort'));

            expect(spy).not.toHaveBeenCalled();
        });

        it('does NOT react to aparte-abort before start()', () => {
            client = new AparteClient({ autoRegister: false });
            const spy = vi.spyOn(client, 'abort');

            window.dispatchEvent(new CustomEvent('aparte-abort'));

            expect(spy).not.toHaveBeenCalled();
        });
    });

    // ─── _isAborted reset on new send ─────────────────────────────────────

    describe('a Stop, then a new send', () => {
        it('answers the next send as usual', async () => {
            const h = open();
            h.client.abort();

            expect(await h.send('hello')).toBe('done');
            expect(h.requests).toHaveLength(1);
        });
    });

    // ─── tool capability gate ──────────────────────────────────────────────
    // Regression: send/retry/edit must gate `tools` identically. The gate lives in
    // one place so they can't drift — the drift is exactly
    // what shipped `tools` on the initial send while retry/edit omitted them.
    //
    // The gate asks whether the model said it CANNOT, not whether it said it can.
    // The old default — strip unless `function_calling` is declared — made the whole
    // tool surface unreachable on the primary path, because a compat provider
    // declares no models synchronously and a `/models` listing says nothing about
    // tools. See client/__tests__/tools-reach-the-model.test.ts for the full story.
    describe('the tools sent — function_calling capability gate', () => {
        const tool = { name: 'search', description: 'Search', parameters: {} } as unknown;

        /** The tools a send puts on the request when `model` is the current one. */
        async function toolsSent(model: unknown): Promise<unknown[]> {
            const cfg = new AparteConfig();
            vi.spyOn(cfg, 'getCurrentModel').mockReturnValue(model as never);
            vi.spyOn(cfg, 'getTools').mockReturnValue([tool] as never);
            const h = open({ config: cfg });
            await h.send('hi');
            return h.requests[0]!.tools ?? [];
        }

        it('returns registered tools when the model declares function_calling', async () => {
            expect(await toolsSent({ id: 'm', name: 'M', capabilities: ['function_calling'] })).toEqual([tool]);
        });

        it('returns [] when the model lacks function_calling (tools still registered)', async () => {
            expect(await toolsSent({ id: 'm', name: 'M', capabilities: [] })).toEqual([]);
        });

        it('returns the registered tools when there is no current model', async () => {
            // Not `[]`. An unknown model is the COMMON case — `setModelConfig` with
            // an id, or a selector filling one from a fetched list — and stripping
            // there turned an explicit `registerTool` into a silent no-op. A model
            // that declares its capabilities and omits function calling is still
            // honoured, which is the test just above.
            expect(await toolsSent(undefined)).toEqual([tool]);
        });
    });

    // ─── agnostic API surface ──────────────────────────────────────────────

    describe('agnostic / no-DOM coupling', () => {
        it('does not reference document or window in constructor when autoRegister is false', () => {
            // AparteClient can be constructed in any environment; the only
            // DOM access happens in start() (window.addEventListener) and
            // a send (document.getElementById). Construction itself is safe.
            const docSpy = vi.spyOn(document, 'getElementById');
            client = new AparteClient({ autoRegister: false });
            expect(docSpy).not.toHaveBeenCalled();
        });

        it('exposes abort() as a plain method (no DOM interaction)', () => {
            client = new AparteClient({ autoRegister: false });
            // abort() only touches internal state + controllers — no DOM.
            const docSpy = vi.spyOn(document, 'getElementById');
            client.abort();
            expect(docSpy).not.toHaveBeenCalled();
        });
    });

    // ─── _buildMessages with AparteContentPart[] ────────────────────────────

    /** The content of the user message a send put on the request. */
    async function contentSent(text: string, files: File[] = [], options: TurnHarnessOptions = {}): Promise<AparteChatMessage['content']> {
        const h = open(options);
        await h.send(text, { files });
        return h.requests[0]!.messages.find((m) => m.role === 'user')!.content;
    }

    /** The content parts made of `files`: what the request carries beside the text. */
    async function partsSent(files: File[], options: TurnHarnessOptions = {}): Promise<any[]> {
        const content = await contentSent('hi', files, options);
        return typeof content === 'string' ? [] : content.slice(1);
    }

    describe('the message sent — AparteContentPart[] support', () => {
        it('builds a plain string user message when no parts are passed', async () => {
            expect(await contentSent('hello')).toBe('hello');
        });

        it('builds a content array when image parts are passed', async () => {
            // Two bytes whose base64 is `abc=`.
            const png = new File([new Uint8Array([0x69, 0xb7])], 'a.png', { type: 'image/png' });
            const sent = await contentSent('describe this', [png]);
            expect(Array.isArray(sent)).toBe(true);
            const content = sent as Array<{ type: string }>;
            expect(content[0]).toEqual({ type: 'text', text: 'describe this' });
            expect(content[1]).toEqual({ type: 'image', image: 'data:image/png;base64,abc=', mimeType: 'image/png' });
        });

        it('falls back to plain string when parts array is empty', async () => {
            expect(await contentSent('no image', [])).toBe('no image');
        });
    });

    // ─── _filesToContentParts ─────────────────────────────────────────────

    describe('the files of a message, as parts', () => {
        it('converts an image File to an AparteImagePart', async () => {
            // Create a minimal fake image File
            const blob = new Blob(['fake-png-data'], { type: 'image/png' });
            const file = new File([blob], 'test.png', { type: 'image/png' });

            const parts = await partsSent([file]);

            expect(parts).toHaveLength(1);
            expect(parts[0].type).toBe('image');
            expect(parts[0].mimeType).toBe('image/png');
            expect(typeof parts[0].image).toBe('string');
            expect(parts[0].image).toMatch(/^data:image\/png;base64,/);
        });

        it('ignores non-image files, and says so', async () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const pdfBlob = new Blob(['pdf-data'], { type: 'application/pdf' });
            const pdfFile = new File([pdfBlob], 'doc.pdf', { type: 'application/pdf' });

            const parts = await partsSent([pdfFile]);

            expect(parts).toHaveLength(0);
            // The chip is still on screen: dropping the bytes in silence reads as the
            // model ignoring the attachment. See `a-binary-attachment-is-announced-not-swallowed`.
            expect(warn).toHaveBeenCalledTimes(1);
            expect(String(warn.mock.calls[0]?.[0])).toContain('doc.pdf');
        });

        it('returns empty array for empty input', async () => {
            const parts = await partsSent([]);
            expect(parts).toHaveLength(0);
        });

        it('filters non-image files while keeping image files', async () => {
            const imgBlob = new Blob(['img-data'], { type: 'image/jpeg' });
            const imgFile = new File([imgBlob], 'photo.jpg', { type: 'image/jpeg' });
            const pdfBlob = new Blob(['pdf-data'], { type: 'application/pdf' });
            const pdfFile = new File([pdfBlob], 'doc.pdf', { type: 'application/pdf' });

            const parts = await partsSent([imgFile, pdfFile]);

            expect(parts).toHaveLength(1);
            expect(parts[0].type).toBe('image');
            expect(parts[0].mimeType).toBe('image/jpeg');
        });
    });

    // ─── _selectFilesToInject (rawFileInject mode + fileInjectFilter veto) ──

    describe('which files are inlined', () => {
        const img = new File([new Blob(['x'], { type: 'image/png' })], 'a.png', { type: 'image/png' });
        const md = new File([new Blob(['# hi'], { type: 'text/markdown' })], 'notes.md', { type: 'text/markdown' });
        const env = new File([new Blob(['KEY=1'])], '.env', { type: '' });

        /** Those of `files` whose content reached the request. */
        async function injected(files: File[], options: TurnHarnessOptions = {}): Promise<File[]> {
            const parts = await partsSent(files, options);
            return files.filter((file) => parts.some((part) => (file.type.startsWith('image/')
                ? part.type === 'image'
                : part.type === 'text' && part.text.includes(`// File: ${file.name}\n`))));
        }

        it("keeps everything in the default 'all' mode", async () => {
            expect(await injected([img, md, env])).toEqual([img, md, env]);
        });

        it("keeps only images in 'images-only' mode", async () => {
            expect(await injected([img, md], { rawFileInject: 'images-only' })).toEqual([img]);
        });

        it("keeps nothing in 'none' mode", async () => {
            expect(await injected([img, md], { rawFileInject: 'none' })).toEqual([]);
        });

        it('fileInjectFilter vetoes individual files after the mode', async () => {
            expect(await injected([md, env], { fileInjectFilter: (f: File) => !f.name.endsWith('.env') })).toEqual([md]);
        });

        it('fileInjectFilter also applies to images', async () => {
            expect(await injected([img], { rawFileInject: 'images-only', fileInjectFilter: () => false })).toEqual([]);
        });
    });

    // ─── aparte-retry / aparte-edit listener registration ─────────────────────

    describe('aparte-retry + aparte-edit listeners', () => {
        it('registers aparte-retry listener on start()', () => {
            const spy = vi.spyOn(window, 'addEventListener');
            client = new AparteClient({ autoRegister: false });
            client.start();
            const names = spy.mock.calls.map(c => c[0]);
            expect(names).toContain('aparte-retry');
        });

        it('registers aparte-edit listener on start()', () => {
            const spy = vi.spyOn(window, 'addEventListener');
            client = new AparteClient({ autoRegister: false });
            client.start();
            const names = spy.mock.calls.map(c => c[0]);
            expect(names).toContain('aparte-edit');
        });

        it('removes aparte-retry listener on stop()', () => {
            const spy = vi.spyOn(window, 'removeEventListener');
            client = new AparteClient({ autoRegister: false });
            client.start();
            client.stop();
            const names = spy.mock.calls.map(c => c[0]);
            expect(names).toContain('aparte-retry');
        });

        it('removes aparte-edit listener on stop()', () => {
            const spy = vi.spyOn(window, 'removeEventListener');
            client = new AparteClient({ autoRegister: false });
            client.start();
            client.stop();
            const names = spy.mock.calls.map(c => c[0]);
            expect(names).toContain('aparte-edit');
        });

        it('does not react to aparte-retry before start()', async () => {
            const target = chatWithExchange('idle');
            client = new AparteClient({ autoRegister: false, config: answering() });
            window.dispatchEvent(new CustomEvent('aparte-retry', { detail: { messageId: 'a1', targetId: 'idle' } }));
            await tick();
            expect(target.addSiblingOf).not.toHaveBeenCalled();
        });

        it('does not react to aparte-edit before start()', async () => {
            const target = chatWithExchange('idle');
            client = new AparteClient({ autoRegister: false, config: answering() });
            window.dispatchEvent(new CustomEvent('aparte-edit', { detail: { messageId: 'u1', content: 'y', targetId: 'idle' } }));
            await tick();
            expect(target.updateMessage).not.toHaveBeenCalled();
        });

        it('hears aparte-retry while started', async () => {
            const target = chatWithExchange('started');
            client = new AparteClient({ autoRegister: false, config: answering() });
            client.start();
            window.dispatchEvent(new CustomEvent('aparte-retry', { detail: { messageId: 'a1', targetId: 'started' } }));
            await tick();
            expect(target.addSiblingOf).toHaveBeenCalledOnce();
        });

        it('hears aparte-edit while started', async () => {
            const target = chatWithExchange('started');
            client = new AparteClient({ autoRegister: false, config: answering() });
            client.start();
            window.dispatchEvent(new CustomEvent('aparte-edit', { detail: { messageId: 'u1', content: 'new text', targetId: 'started' } }));
            await tick();
            expect(target.truncateResponsesAfter).toHaveBeenCalledOnce();
        });

        it('does not hear aparte-retry after stop()', async () => {
            const target = chatWithExchange('stopped');
            client = new AparteClient({ autoRegister: false, config: answering() });
            client.start();
            client.stop();
            window.dispatchEvent(new CustomEvent('aparte-retry', { detail: { messageId: 'a1', targetId: 'stopped' } }));
            await tick();
            expect(target.addSiblingOf).not.toHaveBeenCalled();
        });
    });

    // ─── _resolveTarget ────────────────────────────────────────────────────
    // Asked with a retry, which also takes a target that cannot append a message.

    /** A started client is asked to retry `a1`, in the chat named `targetId` if there is one. */
    async function retry(options: ConstructorParameters<typeof AparteClient>[0] = {}, targetId?: string): Promise<void> {
        client = new AparteClient({ autoRegister: false, config: answering(), ...options });
        client.start();
        window.dispatchEvent(new CustomEvent('aparte-retry', { detail: { messageId: 'a1', ...(targetId ? { targetId } : {}) } }));
        await tick();
    }

    /** What a retry asks of a chat, on `el`. */
    const watched = <T extends HTMLElement>(el: T): T & { addSiblingOf: ReturnType<typeof vi.fn> } => Object.assign(el, {
        getMessages: () => [
            { id: 'u1', role: 'user', content: 'hi', timestamp: 1 },
            { id: 'a1', role: 'assistant', content: 'hello', timestamp: 2 },
        ],
        addSiblingOf: vi.fn((_existingId: string, msg: { id: string }) => msg.id),
    });

    /** The one exchange, in a real viewport. */
    const seeded = (viewport: AparteChatViewport): AparteChatViewport => {
        viewport.appendMessage({ id: 'u1', role: 'user', content: 'hi', timestamp: 1 });
        viewport.appendMessage({ id: 'a1', role: 'assistant', content: 'hello', timestamp: 2 });
        return viewport;
    };
    /** A retry reached it: another reply stands where `a1` was. */
    const wasRetried = (viewport: AparteChatViewport): boolean => {
        const shown = viewport.getMessages();
        return shown.length === 2 && shown[1]!.id !== 'a1';
    };

    describe('which chat an event is for', () => {
        it('returns null when no target is in the DOM and no resolver provided', async () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            await retry();
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('no target found'));
        });

        it('resolves via targetId when element is in the DOM', async () => {
            const el = watched(document.createElement('div'));
            el.id = 'test-target';
            place(el);

            await retry({}, 'test-target');
            expect(el.addSiblingOf).toHaveBeenCalledOnce();
        });

        it('resolves via targetResolver when provided', async () => {
            const el = watched(document.createElement('div'));
            await retry({ targetResolver: () => el });
            expect(el.addSiblingOf).toHaveBeenCalledOnce();
        });

        it('resolves aparte-chat-viewport via DOM scan fallback', async () => {
            // The querySelector matches on tag name.
            const viewport = seeded(place(document.createElement('aparte-chat-viewport') as AparteChatViewport));
            await retry();
            expect(wasRetried(viewport)).toBe(true);
        });

        it('resolves the viewport when an <aparte-chat> shell (no appendMessage) wraps it', async () => {
            // Regression: the bare-vanilla layout. The shell matches the selector
            // FIRST but owns no appendMessage — a blind candidates[0] returned the
            // shell, so retry/edit (and, before its own fix, send) silently no-op'd.
            const shell = place(document.createElement('aparte-chat'));
            const viewport = seeded(shell.querySelector('aparte-chat-viewport') as AparteChatViewport);

            await retry();
            expect(wasRetried(viewport)).toBe(true); // NOT the shell
        });

        it('resolves a shell addressed by id to its delegated viewport', async () => {
            // An id on the <aparte-chat> shell (not the viewport) must still reach
            // the renderable viewport.
            const other = seeded(place(document.createElement('aparte-chat')).querySelector('aparte-chat-viewport') as AparteChatViewport);
            const shell = document.createElement('aparte-chat');
            shell.id = 'my-chat';
            const viewport = seeded(place(shell).querySelector('aparte-chat-viewport') as AparteChatViewport);

            await retry({}, 'my-chat');
            expect(wasRetried(viewport)).toBe(true);
            expect(wasRetried(other)).toBe(false);
        });
    });

    // ─── _asRenderTarget ──────────────────────────────────────────────────
    describe('what a chat is written into', () => {
        /** A send to the element `targetResolver` answers. */
        function sendTo(el: HTMLElement | null): void {
            client = new AparteClient({ autoRegister: false, config: answering(), targetResolver: () => el });
            client.start();
            window.dispatchEvent(new CustomEvent('aparte-send', { detail: { content: 'hi' } }));
        }

        // An element of the app's own: aparté's is written through the store it shows.
        it('returns the element itself when it exposes appendMessage', () => {
            const el = document.createElement('div');
            (el as any).appendMessage = vi.fn();
            sendTo(el);
            expect((el as any).appendMessage).toHaveBeenCalled();
        });

        it('returns the delegated .viewport when the element itself cannot render', () => {
            const shell = document.createElement('aparte-chat');
            const viewport = document.createElement('div');
            (viewport as any).appendMessage = vi.fn();
            Object.defineProperty(shell, 'viewport', { get: () => viewport, configurable: true });
            sendTo(shell);
            expect((viewport as any).appendMessage).toHaveBeenCalled();
        });

        it('returns null when neither the element nor its viewport can render', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            const none = expect.stringContaining('No target element found');
            sendTo(document.createElement('div'));
            expect(warn).toHaveBeenLastCalledWith(none);
            client.stop();
            warn.mockClear();
            sendTo(null);
            expect(warn).toHaveBeenLastCalledWith(none);
        });
    });

    // ─── scopeToTargetId ──────────────────────────────────────────────────

    describe('scopeToTargetId', () => {
        it('accepts scopeToTargetId option without error', () => {
            client = new AparteClient({ autoRegister: false, scopeToTargetId: 'chat-1' });
            expect(client).toBeDefined();
        });

        /** A started client of one chat, asked about the chat named `targetId`. */
        async function ask(type: 'aparte-retry' | 'aparte-edit', targetId: string, scope?: string) {
            const target = chatWithExchange(targetId);
            client = new AparteClient({ autoRegister: false, config: answering(), ...(scope ? { scopeToTargetId: scope } : {}) });
            client.start();
            window.dispatchEvent(new CustomEvent(type, {
                detail: type === 'aparte-retry' ? { messageId: 'a1', targetId } : { messageId: 'u1', content: 'new', targetId },
            }));
            await tick();
            return target;
        }

        it('does NOT retry when targetId does not match scope', async () => {
            const target = await ask('aparte-retry', 'chat-2', 'chat-1');  // different target
            expect(target.addSiblingOf).not.toHaveBeenCalled();
        });

        it('DOES retry when targetId matches scope', async () => {
            const target = await ask('aparte-retry', 'chat-1', 'chat-1');  // matches
            expect(target.addSiblingOf).toHaveBeenCalledOnce();
        });

        it('does NOT edit when targetId does not match scope', async () => {
            const target = await ask('aparte-edit', 'chat-99', 'chat-1');
            expect(target.truncateResponsesAfter).not.toHaveBeenCalled();
        });

        it('DOES edit when targetId matches scope', async () => {
            const target = await ask('aparte-edit', 'chat-1', 'chat-1');
            expect(target.truncateResponsesAfter).toHaveBeenCalledOnce();
        });

        it('two scoped clients each only handle their own events', async () => {
            const chatA = chatWithExchange('chat-A');
            const asked1: unknown[] = [];
            const asked2: unknown[] = [];
            const client1 = new AparteClient({ autoRegister: false, config: answering(asked1), scopeToTargetId: 'chat-A' });
            const client2 = new AparteClient({ autoRegister: false, config: answering(asked2), scopeToTargetId: 'chat-B' });
            client1.start();
            client2.start();

            window.dispatchEvent(new CustomEvent('aparte-retry', {
                detail: { messageId: 'a1', targetId: 'chat-A' }
            }));
            await vi.waitFor(() => expect(asked1).toHaveLength(1));

            expect(chatA.addSiblingOf).toHaveBeenCalledOnce();
            expect(asked2).toHaveLength(0);

            client1.stop();
            client2.stop();
        });

        it('unscoped client handles all events regardless of targetId', async () => {
            const target = await ask('aparte-retry', 'any-target');  // no scopeToTargetId
            expect(target.addSiblingOf).toHaveBeenCalledOnce();
        });
    });

    // ─── _handleRetry / _handleEdit behavior ──────────────────────────────
    //
    // These tests exercise the orchestration of the retry/edit handlers up to
    // the streaming layer. aparteGlobalConfig has no provider configured in the test
    // env, so the handler returns early at the provider-lookup line — that's
    // intentional: we want to verify the **target-side calls** (addSiblingOf,
    // truncateResponsesAfter, fallback to truncateFrom, updateMessage) without
    // wiring a full streaming mock.

    describe('aparte-retry', () => {
        function makeRetryTarget() {
            const target: any = document.createElement('div');
            target.id = 'retry-target';
            target.getMessages = vi.fn(() => [
                { id: 'u1', role: 'user', content: 'hi', timestamp: 1 },
                { id: 'a1', role: 'assistant', content: 'hello', timestamp: 2 },
            ]);
            target.addSiblingOf = vi.fn((_existingId: string, msg: any) => msg.id);
            target.appendMessage = vi.fn();
            target.updateMessage = vi.fn();
            return target;
        }

        it('calls addSiblingOf on the resolved target with the retried messageId', async () => {
            const target = makeRetryTarget();
            document.body.appendChild(target);

            client = new AparteClient({ autoRegister: false });
            client.start();

            window.dispatchEvent(new CustomEvent('aparte-retry', {
                detail: { messageId: 'a1', targetId: 'retry-target' },
            }));
            await Promise.resolve();
            await Promise.resolve();

            expect(target.addSiblingOf).toHaveBeenCalledOnce();
            const [existingId, newMsg] = target.addSiblingOf.mock.calls[0];
            expect(existingId).toBe('a1');
            expect(newMsg).toMatchObject({ role: 'assistant', status: 'pending' });
            expect(typeof newMsg.id).toBe('string');

            target.remove();
        });

        it('returns early when messageId is missing from event detail', async () => {
            const target = makeRetryTarget();
            document.body.appendChild(target);

            client = new AparteClient({ autoRegister: false });
            client.start();

            window.dispatchEvent(new CustomEvent('aparte-retry', { detail: {} }));
            await Promise.resolve();

            expect(target.addSiblingOf).not.toHaveBeenCalled();
            target.remove();
        });

        it('warns and returns when no target is resolvable', async () => {
            const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            client = new AparteClient({ autoRegister: false });
            client.start();

            window.dispatchEvent(new CustomEvent('aparte-retry', {
                detail: { messageId: 'a1', targetId: 'does-not-exist' },
            }));
            await Promise.resolve();

            expect(warnSpy).toHaveBeenCalledWith(
                expect.stringContaining('aparte-retry'),
            );
        });
    });

    describe('aparte-edit', () => {
        function makeEditTarget(opts: { withTruncateResponsesAfter?: boolean } = {}) {
            const target: any = document.createElement('div');
            target.id = 'edit-target';
            target.getMessages = vi.fn(() => [
                { id: 'u1', role: 'user', content: 'old', timestamp: 1 },
                { id: 'a1', role: 'assistant', content: 'reply', timestamp: 2 },
            ]);
            target.updateMessage = vi.fn();
            target.appendMessage = vi.fn();
            target.truncateFrom = vi.fn();
            if (opts.withTruncateResponsesAfter ?? true) {
                target.truncateResponsesAfter = vi.fn();
            }
            return target;
        }

        /** A config whose one model answers with nothing: an edit changes nothing without one. */
        function answering(): AparteConfig {
            const config = new AparteConfig();
            config.registerAIProvider({
                id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }), getModels: () => [{ id: 'm', name: 'M' }],
                chat: async () => new ReadableStream({ start: (out) => out.close() }),
            } as never);
            config.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
            return config;
        }

        it('updates the user message content with the new value', async () => {
            const target = makeEditTarget();
            document.body.appendChild(target);

            client = new AparteClient({ autoRegister: false, config: answering() });
            client.start();

            window.dispatchEvent(new CustomEvent('aparte-edit', {
                detail: { messageId: 'u1', content: 'new question', targetId: 'edit-target' },
            }));
            await Promise.resolve();
            await Promise.resolve();

            expect(target.updateMessage).toHaveBeenCalledWith('u1', { content: 'new question' });
            target.remove();
        });

        it('prefers truncateResponsesAfter when available', async () => {
            const target = makeEditTarget({ withTruncateResponsesAfter: true });
            document.body.appendChild(target);

            client = new AparteClient({ autoRegister: false, config: answering() });
            client.start();

            window.dispatchEvent(new CustomEvent('aparte-edit', {
                detail: { messageId: 'u1', content: 'edited', targetId: 'edit-target' },
            }));
            await Promise.resolve();
            await Promise.resolve();

            expect(target.truncateResponsesAfter).toHaveBeenCalledWith('u1');
            expect(target.truncateFrom).not.toHaveBeenCalled();
            target.remove();
        });

        it('falls back to truncateFrom on the next assistant message when truncateResponsesAfter is absent', async () => {
            const target = makeEditTarget({ withTruncateResponsesAfter: false });
            document.body.appendChild(target);

            client = new AparteClient({ autoRegister: false, config: answering() });
            client.start();

            window.dispatchEvent(new CustomEvent('aparte-edit', {
                detail: { messageId: 'u1', content: 'edited', targetId: 'edit-target' },
            }));
            await Promise.resolve();
            await Promise.resolve();

            expect(target.truncateFrom).toHaveBeenCalledWith('a1');
            target.remove();
        });

        it('returns early when newContent is undefined', async () => {
            const target = makeEditTarget();
            document.body.appendChild(target);

            client = new AparteClient({ autoRegister: false });
            client.start();

            window.dispatchEvent(new CustomEvent('aparte-edit', {
                detail: { messageId: 'u1', targetId: 'edit-target' },
            }));
            await Promise.resolve();

            expect(target.updateMessage).not.toHaveBeenCalled();
            expect(target.truncateResponsesAfter).not.toHaveBeenCalled();
            target.remove();
        });

        it('warns and returns when no target is resolvable', async () => {
            const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            client = new AparteClient({ autoRegister: false });
            client.start();

            window.dispatchEvent(new CustomEvent('aparte-edit', {
                detail: { messageId: 'u1', content: 'edited', targetId: 'does-not-exist' },
            }));
            await Promise.resolve();

            expect(warnSpy).toHaveBeenCalledWith(
                expect.stringContaining('aparte-edit'),
            );
        });
    });

    // ─── HITL decision channel (_awaitToolDecision) ────────────────────────
    //
    // The full agent loop needs a streaming provider mock (out of scope here),
    // but the decision channel itself only touches `document` events + the
    // abort signal, so its new { approved, payload } contract is unit-testable.

});

// ─── API key resolution: keyResolver + aparteGlobalConfig fallback ──────────────────
// Regression guard for the disconnected key channel: setKeyProvider() feeds
// aparteGlobalConfig.getKey(), which the chat path must consult when no options.keyResolver
// is supplied. Previously the chat only read options.keyResolver, so a key set via
// aparteGlobalConfig.setKeyProvider() never reached the provider.
describe('AparteClient — API key resolution', () => {
    let client: AparteClient | undefined;

    afterEach(() => {
        client?.stop();
        client = undefined;
        vi.restoreAllMocks();
    });

    function makeSendTarget(): any {
        const el = document.createElement('div') as any;
        el.appendMessage = vi.fn();
        el.updateMessage = vi.fn();
        el.addSegment = vi.fn();
        return el;
    }

    function makeMockProvider(chat: any): any {
        return {
            id: 'mock',
            getMetadata: () => ({ id: 'mock', name: 'Mock' }),
            getModels: () => [{ id: 'm', name: 'M' }],
            // chat rejects so the stream never runs — we only assert the key it received.
            chat,
        };
    }

    /**
     * A shell like `<aparte-chat>`: it owns NO appendMessage and delegates
     * rendering to its `.viewport`. Two of these on a page is the multi-chat
     * case, and `target`/`targetId` is how a send says which one it came from.
     */
    function makeShellTarget(id: string): { shell: HTMLElement; viewport: { appendMessage: ReturnType<typeof vi.fn> } } {
        // A real element, so the client can dispatch its lifecycle events on it
        // the way it does on a real viewport. The spies are kept as their own
        // object and merged in, which keeps them typed without casting the element.
        const spies = {
            appendMessage: vi.fn(),
            updateMessage: vi.fn(),
            addSegment: vi.fn(),
            getMessages: vi.fn(() => []),
        };
        const viewport = document.createElement('div');
        Object.assign(viewport, spies);
        const shell = document.createElement('div');
        // `data-aparte-chat` is one of the three chat-host shapes core accepts (the
        // three non-Angular wrappers render exactly this div), and it is what makes
        // the shell a CHAT rather than an anonymous wrapper — the client's
        // chat-id lookup and `aparte-composer._ownTargetId` on the receive side climb to it.
        shell.setAttribute('data-aparte-chat', '');
        shell.id = id;
        (shell as unknown as { viewport: unknown }).viewport = viewport;
        shell.appendChild(viewport);
        document.body.appendChild(shell);
        return { shell, viewport: spies };
    }

    it('routes a send by targetId to that host viewport, not to the first chat on the page', async () => {
        // Regression: a send resolved targetId by requiring appendMessage ON
        // the element, which an <aparte-chat> shell doesn't have — so the id path
        // warned and fell through to a DOM scan that picks the FIRST chat. With two
        // chats, chat B's reply rendered inside chat A.
        vi.spyOn(console, 'error').mockImplementation(() => undefined); // chat rejects on purpose
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const cfg = new AparteConfig();
        cfg.registerAIProvider(makeMockProvider(vi.fn().mockRejectedValue(new Error('stop after routing'))));
        cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });

        const a = makeShellTarget('chat-a');
        const b = makeShellTarget('chat-b');
        client = new AparteClient({ config: cfg, autoRegister: false });
        client.start();

        window.dispatchEvent(new CustomEvent('aparte-send', { detail: { content: 'hi B', targetId: 'chat-b' } }));
        await vi.waitFor(() => expect(b.viewport.appendMessage).toHaveBeenCalled());

        expect(a.viewport.appendMessage, 'the other chat must stay untouched').not.toHaveBeenCalled();
        expect(warn.mock.calls.flat().join(' ')).not.toContain('targetId present but element not found');

        a.shell.remove();
        b.shell.remove();
    });

    /*
     * The lifecycle events must name the CHAT, not the element that renders.
     *
     * `dispatchLifecycleEvent` stamps `target.id`, and the target is the render
     * target — an `<aparte-chat>` shell's `.viewport`, which carries no id of its
     * own. So every event went out with `targetId: undefined`, and the receive side
     * (`aparte-composer._isForThisComposer`) reads a missing id as "for me",
     * deliberately, so a single-chat page needs no wiring. On a two-chat page that
     * made one chat's turn drive every composer: chat A's stop button re-enabled
     * itself on chat B's `-done`, and A's open elicitation panel was evicted.
     */
    it('stamps a lifecycle event with the id of the chat, not of the viewport that renders', async () => {
        const cfg = new AparteConfig();
        cfg.registerAIProvider(makeMockProvider(vi.fn()));
        cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
        cfg.setKeyProvider(() => 'k');
        cfg.setTransport({
            chat: () => new ReadableStream({
                start(c) { c.enqueue({ type: 'done' }); c.close(); },
            }),
        } as never);

        const a = makeShellTarget('chat-a');
        const b = makeShellTarget('chat-b');

        const seen: { name: string; targetId: unknown }[] = [];
        const record = (e: Event) => seen.push({
            name: e.type,
            targetId: (e as CustomEvent).detail?.targetId,
        });
        window.addEventListener('aparte-message-start', record);
        window.addEventListener('aparte-message-done', record);

        client = new AparteClient({ config: cfg, autoRegister: false });
        client.start();
        window.dispatchEvent(new CustomEvent('aparte-send', { detail: { content: 'hi B', targetId: 'chat-b' } }));
        await vi.waitFor(() => expect(seen.some(s => s.name === 'aparte-message-done')).toBe(true));

        window.removeEventListener('aparte-message-start', record);
        window.removeEventListener('aparte-message-done', record);

        expect(
            seen.map(s => s.targetId),
            'an unstamped lifecycle event is read as "for every chat on the page"',
        ).toEqual(['chat-b', 'chat-b']);

        a.shell.remove();
        b.shell.remove();
    });

    it('falls back to aparteGlobalConfig.getKey() when no keyResolver is set', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined); // chat rejects on purpose
        const cfg = new AparteConfig();
        const chatSpy = vi.fn().mockRejectedValue(new Error('stop after key check'));
        cfg.registerAIProvider(makeMockProvider(chatSpy));
        cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
        cfg.setKeyProvider(() => 'sk-from-config');
        const getKeySpy = vi.spyOn(cfg, 'getKey');

        const target = makeSendTarget();
        client = new AparteClient({ config: cfg, autoRegister: false, targetResolver: () => target });
        client.start();

        window.dispatchEvent(new CustomEvent('aparte-send', { detail: { content: 'hi' } }));
        await vi.waitFor(() => expect(chatSpy).toHaveBeenCalled());

        expect(getKeySpy).toHaveBeenCalledWith('mock');
        expect(chatSpy.mock.calls[0][1]).toBe('sk-from-config');
    });

    it('prefers options.keyResolver over the aparteGlobalConfig key channel', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined); // chat rejects on purpose
        const cfg = new AparteConfig();
        const chatSpy = vi.fn().mockRejectedValue(new Error('stop after key check'));
        cfg.registerAIProvider(makeMockProvider(chatSpy));
        cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
        cfg.setKeyProvider(() => 'sk-from-config');
        const getKeySpy = vi.spyOn(cfg, 'getKey');

        const target = makeSendTarget();
        client = new AparteClient({
            config: cfg,
            autoRegister: false,
            targetResolver: () => target,
            keyResolver: () => 'sk-from-resolver',
        });
        client.start();

        window.dispatchEvent(new CustomEvent('aparte-send', { detail: { content: 'hi' } }));
        await vi.waitFor(() => expect(chatSpy).toHaveBeenCalled());

        expect(chatSpy.mock.calls[0][1]).toBe('sk-from-resolver');
        expect(getKeySpy).not.toHaveBeenCalled();
    });
});

// ─── the compaction notice on the wire ──────────────────────────────────────
// Compaction itself is `@aparte/plugin-compaction`'s; what stays in core is the
// contract it relies on: a message flagged `compaction: true`, appended by whoever
// summarised, goes out under a preamble saying what it is — on BOTH history paths,
// retry/edit's and the ordinary send's. The first review of the feature found the
// preamble on the first and not on the second, which is the path every normal turn takes.
describe('AparteClient — a compaction notice goes out under a preamble', () => {
    const exchange = (n: number, text: string): AparteMessage[] => [
        { id: 'u' + n, role: 'user', content: text + ' question ' + n, timestamp: n * 2, status: 'completed' },
        { id: 'a' + n, role: 'assistant', content: text + ' answer ' + n, timestamp: n * 2 + 1, status: 'completed' },
    ];

    it('prefixes the notice on retry/edit and on send, and leaves the other messages alone', async () => {
        const notice: AparteMessage = {
            id: 'c1', role: 'user', compaction: true, timestamp: 1, status: 'completed',
            content: '**Conversation summary**' + String.fromCharCode(10) + 'SUMMARY',
        };
        // The history that leaves joins the notice to the user turn right after it.
        const historyOn = async (type: string, detail: Record<string, unknown>) => {
            const h = open({ seed: [notice, ...exchange(2, 'next')] });
            await h.turn(type, detail);
            const [first, ...rest] = h.requests[0]!.messages as { role: string; content: string }[];
            const [head, question] = first!.content.split(/\n\n(?=next question)/);
            return [{ role: first!.role, content: head! }, { role: first!.role, content: question! }, ...rest];
        };

        const viaRetry = await historyOn('aparte-retry', { messageId: 'a2' });
        expect(viaRetry[0]!.role).toBe('user');
        expect(viaRetry[0]!.content).toMatch(/^The earlier part of this conversation was compacted[.]/);
        expect(viaRetry[0]!.content).toContain('SUMMARY');
        expect(viaRetry[1]!.content).toBe('next question 2');

        const viaSend = await historyOn('aparte-send', { content: 'and then' });
        expect(viaSend[0]!.role).toBe('user');
        expect(viaSend[0]!.content).toMatch(/^The earlier part of this conversation was compacted[.]/);
        expect(viaSend[0]!.content).toContain('SUMMARY');
        expect(viaSend[2]!.content).toBe('next answer 2');
    });
});
