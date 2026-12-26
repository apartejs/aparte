// @vitest-environment jsdom
/**
 * A retry or an edit sends the message as it was sent: its text AND its files.
 *
 * A send reads the files the person picked and inlines them as parts. A retry and an edit
 * used to rebuild the message from its text alone: a picture sent with no text went out
 * as nothing at all — no user message, no image — so the retry failed the same way, or the
 * model answered about nothing; with text, the text went and the picture did not. A runner
 * whose agent keeps its own memory cannot make up for it: that memory holds nothing of a
 * turn that failed before its first word.
 *
 * The files are read back from the message's attachments: the `File` a send keeps on
 * `blob`, else a `blob:` or `data:` address (what a storage adapter rebuilds on reload).
 * An address on the web is not fetched. Further back in the history the files are not sent
 * again, and a message with no text stands as the names of its files rather than vanish,
 * so the answer after it still follows a question.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { AparteClient } from '../aparte-client.js';
import type { AparteStreamRunOptions } from '../stream-adapter.js';
import type { AparteMessage, AparteSegment } from '../../types/index.js';

function chatHost(seed: AparteMessage[] = []) {
    const host = document.createElement('div');
    host.id = 'host';
    document.body.appendChild(host);
    const messages: AparteMessage[] = [...seed];
    const last = () => messages[messages.length - 1];
    Object.assign(host, {
        appendMessage: (m: AparteMessage) => { messages.push({ ...m }); },
        updateMessage: (id: string, u: Partial<AparteMessage>) => {
            const m = messages.find((x) => x.id === id);
            if (m) Object.assign(m, u);
        },
        addSegment: (s: AparteSegment) => { const m = last(); if (m) m.segments = [...(m.segments ?? []), s]; },
        updateSegment: (id: string, u: Partial<AparteSegment>) => {
            const m = last();
            if (m?.segments) m.segments = m.segments.map((s) => (s.id === id ? { ...s, ...u } as AparteSegment : s));
        },
        getMessages: () => messages,
        updateLastMessage: () => {}, typeName: () => {}, setUsage: () => {},
    });
    return { host, messages };
}

const cleanups: (() => void)[] = [];
afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const answer = (opts: AparteStreamRunOptions): void => {
    opts.emitter({ type: 'run-start' });
    opts.emitter({ type: 'turn-start' });
    opts.emitter({ type: 'text-delta', delta: 'ok' });
    opts.emitter({ type: 'text-flush' });
    opts.emitter({ type: 'run-done' });
};

/** A chat whose runner records each run; `fail` lists the runs that end on a network error. */
function openChat(options: { fail?: number[]; rawFileInject?: 'none'; seed?: AparteMessage[] } = {}) {
    const { host, messages } = chatHost(options.seed);
    const seen: AparteStreamRunOptions[] = [];
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // The user bubble's chips are object URLs, which jsdom does not implement.
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:chip', revokeObjectURL: () => undefined }));
    const client = new AparteClient({
        autoRegister: false,
        ...(options.rawFileInject ? { rawFileInject: options.rawFileInject } : {}),
        streamRunner: async (opts: AparteStreamRunOptions) => {
            seen.push(opts);
            if (options.fail?.includes(seen.length)) throw new TypeError('Failed to fetch');
            answer(opts);
            return undefined;
        },
    } as never);
    client.start();
    cleanups.push(() => client.stop());
    const dispatch = (type: string, detail: Record<string, unknown>) => host.dispatchEvent(
        new CustomEvent(type, { detail: { targetId: 'host', ...detail }, bubbles: true, composed: true }),
    );
    const settled = () => vi.waitFor(() => expect(messages.some((m) => m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming'))).toBe(false));
    const run = async (type: string, detail: Record<string, unknown>) => {
        const runs = seen.length;
        dispatch(type, detail);
        await vi.waitFor(() => expect(seen.length).toBe(runs + 1));
        await settled();
        return seen[runs]!;
    };
    const send = (content: string, files?: File[]) => run('aparte-send', { content, timestamp: Date.now(), ...(files ? { files } : {}) });
    return { seen, messages, run, send };
}

// "\x89PNG", the first bytes of a PNG: read as a data URL, `iVBORw==`.
const cat = new File([new Uint8Array([137, 80, 78, 71])], 'cat.png', { type: 'image/png' });
const catPart = { type: 'image', image: 'data:image/png;base64,iVBORw==', mimeType: 'image/png' };
const pdf = new File(['%PDF-1.4'], 'menu.pdf', { type: 'application/pdf' });

const lastUser = (opts: AparteStreamRunOptions): unknown =>
    [...opts.baseRequest.messages].reverse().find((m) => m.role === 'user')?.content;

describe('a retry or an edit sends the files again', () => {
    it('a picture sent alone goes as the picture, with no empty text beside it', async () => {
        const { send } = openChat();
        const sent = await send('', [cat]);
        expect(lastUser(sent)).toEqual([catPart]);
        expect(sent.userMessage?.content).toEqual([catPart]);
    });

    it('a retry after a failed reply to a picture sent alone sends the picture again', async () => {
        const { messages, send, run } = openChat({ fail: [1] });
        await send('', [cat]);
        const question = messages.find((m) => m.role === 'user')!;
        const failed = messages.find((m) => m.role === 'assistant')!;
        expect(failed.status).toBe('error');

        const retried = await run('aparte-retry', { messageId: failed.id });
        expect(lastUser(retried)).toEqual([catPart]);
        expect(retried.userMessage).toEqual({ content: [catPart], messageId: question.id });
        expect(retried.files).toEqual([cat]);
    });

    it('a retry of a text with a picture sends both', async () => {
        const { messages, send, run } = openChat();
        await send('What is it?', [cat]);
        const reply = messages.find((m) => m.role === 'assistant')!;

        const retried = await run('aparte-retry', { messageId: reply.id });
        const asked = [{ type: 'text', text: 'What is it?' }, catPart];
        expect(lastUser(retried)).toEqual(asked);
        expect(retried.userMessage?.content).toEqual(asked);
        expect(retried.files).toEqual([cat]);
    });

    it('an edit sends the new text with the picture the message still holds', async () => {
        const { messages, send, run } = openChat();
        await send('What is it?', [cat]);
        const question = messages.find((m) => m.role === 'user')!;

        const edited = await run('aparte-edit', { messageId: question.id, content: 'What colour is it?' });
        const asked = [{ type: 'text', text: 'What colour is it?' }, catPart];
        expect(lastUser(edited)).toEqual(asked);
        expect(edited.userMessage).toEqual({ content: asked, messageId: question.id });
        expect(edited.files).toEqual([cat]);
    });

    it('with rawFileInject none, a retry hands the files over and inlines none, as the send did', async () => {
        const { messages, send, run } = openChat({ rawFileInject: 'none' });
        await send('Can you confirm?', [pdf]);
        const reply = messages.find((m) => m.role === 'assistant')!;

        const retried = await run('aparte-retry', { messageId: reply.id });
        expect(lastUser(retried)).toBe('Can you confirm?');
        expect(retried.files).toEqual([pdf]);
    });

    it('a file sent alone that the request does not carry stands as its name, on the send and on its retry', async () => {
        const { messages, send, run } = openChat({ rawFileInject: 'none' });
        const sent = await send('', [pdf]);
        expect(lastUser(sent)).toBe('[Attached: menu.pdf]');
        expect(sent.userMessage?.content, 'the person typed nothing').toBe('');
        const reply = messages.find((m) => m.role === 'assistant')!;

        const retried = await run('aparte-retry', { messageId: reply.id });
        expect(lastUser(retried)).toBe('[Attached: menu.pdf]');
        expect(retried.files).toEqual([pdf]);
    });

    it('a retry of a message with no files carries no files, as before', async () => {
        const { messages, send, run } = openChat();
        await send('hello');
        const reply = messages.find((m) => m.role === 'assistant')!;

        const retried = await run('aparte-retry', { messageId: reply.id });
        expect(lastUser(retried)).toBe('hello');
        expect('files' in retried).toBe(false);
    });

    it('a message restored without its blob is read again from its data: address', async () => {
        const { run } = openChat({
            seed: [
                { id: 'u1', role: 'user', content: '', timestamp: 1, attachments: [{ id: 'a1', name: 'cat.png', type: 'image/png', url: catPart.image }] },
                { id: 'r1', role: 'assistant', content: 'A cat.', timestamp: 2 },
            ],
        });
        const retried = await run('aparte-retry', { messageId: 'r1' });
        expect(lastUser(retried)).toEqual([catPart]);
        expect(retried.files?.map((f) => [f.name, f.type])).toEqual([['cat.png', 'image/png']]);
    });

    it('a file a store turned into JSON is an empty object: the message stands as the name of its file', async () => {
        const { seen, run } = openChat({ seed: JSON.parse(JSON.stringify([
            { id: 'u1', role: 'user', content: '', timestamp: 1, attachments: [{ id: 'a1', name: 'notes.txt', type: 'text/plain', url: 'blob:gone', blob: new File(['words'], 'notes.txt') }] },
            { id: 'a1', role: 'assistant', content: 'ok', timestamp: 2, status: 'completed' },
        ])) as AparteMessage[] });
        vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
        const again = await run('aparte-retry', { messageId: 'a1' });
        expect(seen).toHaveLength(1);
        expect(JSON.stringify(lastUser(again))).not.toContain('[object Object]');
        expect(lastUser(again)).toContain('notes.txt');
        expect(again.files ?? []).toEqual([]);
        expect(vi.mocked(console.warn).mock.calls.some(([text]) => String(text).includes('notes.txt is not sent again'))).toBe(true);
    });

    it('an attachment only on the web is not fetched: the message stands as the name of its file', async () => {
        const fetch = vi.fn(() => Promise.reject(new Error('no network in a retry')));
        vi.stubGlobal('fetch', fetch);
        const { run } = openChat({
            seed: [
                { id: 'u1', role: 'user', content: '', timestamp: 1, attachments: [{ id: 'a1', name: 'cat.png', type: 'image/png', url: 'https://example.com/cat.png' }] },
                { id: 'r1', role: 'assistant', content: 'A cat.', timestamp: 2 },
            ],
        });
        const retried = await run('aparte-retry', { messageId: 'r1' });
        expect(fetch).not.toHaveBeenCalled();
        expect(lastUser(retried)).toBe('[Attached: cat.png]');
        expect('files' in retried).toBe(false);
    });

    it('later in the history, a picture sent alone stands as the name of its file, so the answer still follows a question', async () => {
        const { send } = openChat();
        await send('', [cat]);
        const next = await send('And its name?');
        expect(next.baseRequest.messages.filter((m) => m.role !== 'system')).toEqual([
            { role: 'user', content: '[Attached: cat.png]' },
            { role: 'assistant', content: 'ok' },
            { role: 'user', content: 'And its name?' },
        ]);
    });
});
