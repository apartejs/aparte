// @vitest-environment jsdom
/**
 * A chat is answered once, and its developer is told when it is not: two clients that both answer it (a hook that
 * starts one, and the `start()` of the guide beside it), or a message that nobody took, which simply went away.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../index.js';
import { AparteConfig, aparteGlobalConfig } from '../../config/aparte-config.js';
import { attachConfig } from '../../config/config-context.js';
import { page } from '../../roles/page.js';
import { AparteClient, type AparteClientOptions } from '../aparte-client.js';
import type { AparteChat } from '../../components/chat/aparte-chat.js';
import type { AparteSendEventDetail } from '../../types/events.js';

const clients: AparteClient[] = [];
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
    vi.useFakeTimers();
    page.warned.clear();
    aparteGlobalConfig.setKit(null);
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
    for (const client of clients.splice(0)) client.stop();
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const start = (options: AparteClientOptions = {}): AparteClient => { const client = new AparteClient(options); client.start(); clients.push(client); return client; };
const chat = (id: string, config?: AparteConfig): AparteChat => {
    const el = document.createElement('aparte-chat') as AparteChat;
    el.id = id;
    if (config) attachConfig(el, config);
    document.body.append(el);
    return el;
};
const send = async (el: Element, text = 'Hello'): Promise<void> => {
    const composer = el.querySelector('aparte-composer')!;
    composer.setValue(text);
    composer.submit();
    await vi.advanceTimersByTimeAsync(10_000);
};
const said = (what: RegExp): number => warn.mock.calls.filter(([text]) => what.test(String(text))).length;
const TWICE = /Two clients answer/, NOBODY = /nobody answers this chat/;

it('an app may keep the message in a store that freezes it, and read it there', async () => {
    const el = chat('a');
    const kept: AparteSendEventDetail[] = [];
    el.addEventListener('aparte-send', (e) => { kept.push(Object.freeze((e as CustomEvent<AparteSendEventDetail>).detail)); });
    await send(el);
    expect([kept[0]!.content, kept[0]!.content]).toEqual(['Hello', 'Hello']);
});

describe('two clients on one chat', () => {
    it('says it once, with what to remove', async () => {
        start(); start();
        const el = chat('a');
        await send(el);
        await send(el, 'Again');
        expect(said(TWICE)).toBe(1);
        expect(String(warn.mock.calls.find(([text]) => TWICE.test(String(text)))![0])).toMatch(/useAparteClient.*remove the new AparteClient\(\)\.start\(\)/);
    });

    it.each([
        ['one that was stopped, then another', () => { start().stop(); start(); }],
        ['one started again', () => { const client = start(); client.stop(); client.start(); client.start(); }],
        ['two, each on its chat by its id', () => { start({ scopeToTargetId: 'a' }); start({ scopeToTargetId: 'b' }); }],
        ['one for the page, and one for the other chat', () => { start(); start({ scopeToTargetId: 'b' }); }],
    ])('%s: nothing is said', async (_what, begin) => {
        begin();
        const [a, b] = [chat('a'), chat('b')];
        await send(a);
        await send(b);
        expect(said(TWICE)).toBe(0);
        expect(said(NOBODY)).toBe(0);
    });

    it('two, each on a config of its own: nothing is said', async () => {
        const [one, two] = [new AparteConfig(), new AparteConfig()];
        for (const config of [one, two]) { config.setKit(null); start({ config }); }
        for (const el of [chat('a', one), chat('b', two)]) await send(el);
        expect(said(TWICE)).toBe(0);
        expect(said(NOBODY)).toBe(0);
    });
});

describe('a message nobody takes', () => {
    it('is said once for each chat, with the way out', async () => {
        const [a, b] = [chat('a'), chat('b')];
        await send(a);
        await send(a, 'Is anybody there?');
        expect(said(NOBODY)).toBe(1);
        expect(String(warn.mock.calls.find(([text]) => NOBODY.test(String(text)))![0])).toMatch(/new AparteClient\(\)\.start\(\).*listen to aparte-send/);
        await send(b);
        expect(said(NOBODY)).toBe(2);
    });

    it('is said where the one client of the page is kept to another chat', async () => {
        start({ scopeToTargetId: 'b' });
        await send(chat('a'));
        expect(said(NOBODY)).toBe(1);
    });

    it.each([
        ['on the chat', (el: Element, hear: (e: Event) => void) => el.addEventListener('aparte-send', hear)],
        ['on the window', (_el: Element, hear: (e: Event) => void) => window.addEventListener('aparte-send', hear, { once: true })],
    ])('an app that answers by itself, listening %s, is told nothing', async (_where, listen) => {
        const el = chat('a');
        const got: string[] = [];
        listen(el, (e) => got.push((e as CustomEvent<AparteSendEventDetail>).detail.content));
        await send(el);
        expect(got).toEqual(['Hello']);
        expect(said(NOBODY)).toBe(0);
    });

    it('nor one that reads the message after a while, or copies it whole', async () => {
        for (const read of [async (e: Event) => { await new Promise((done) => setTimeout(done, 3000)); return (e as CustomEvent<AparteSendEventDetail>).detail.content; }, async (e: Event) => ({ ...(e as CustomEvent<AparteSendEventDetail>).detail }).content]) {
            const el = chat('a');
            const got: unknown[] = [];
            el.addEventListener('aparte-send', (e) => { void read(e).then((text) => got.push(text)); });
            await send(el);
            expect(got).toEqual(['Hello']);
            expect(said(NOBODY)).toBe(0);
            el.remove();
        }
    });

    it('one that only watches the event go by is no answer', async () => {
        const el = chat('a');
        el.addEventListener('aparte-send', () => { /* a counter */ });
        await send(el);
        expect(said(NOBODY)).toBe(1);
    });
});
