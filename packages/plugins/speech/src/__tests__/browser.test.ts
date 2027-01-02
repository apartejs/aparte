import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserSpeech } from '../browser.js';
import { SpeechError, type SpeechSession } from '../engine.js';

type Handler = ((event: unknown) => void) | null;

/** The browser's recogniser, driven by hand. */
class FakeRecognition {
    static all: FakeRecognition[] = [];
    static get last(): FakeRecognition { return FakeRecognition.all.at(-1)!; }
    lang = '';
    continuous = false;
    interimResults = false;
    maxAlternatives = 0;
    onstart: Handler = null;
    onresult: Handler = null;
    onerror: Handler = null;
    onend: Handler = null;
    onspeechstart: Handler = null;
    onsoundstart: Handler = null;
    start = vi.fn();
    stop = vi.fn();
    abort = vi.fn();
    constructor() { FakeRecognition.all.push(this); }
    /** Results as a browser lists them: each its text, and whether it is final. */
    says(...results: Array<[string, boolean]>): void {
        this.onresult?.({ results: results.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal })) });
    }
}

const onText = vi.fn();
let aborter: AbortController;

async function listen(lang = 'fr-FR'): Promise<{ rec: FakeRecognition; session: SpeechSession }> {
    const opening = browserSpeech().start({ lang, signal: aborter.signal, onText, onLevel: () => {}, onClosed: () => {} });
    const rec = FakeRecognition.last;
    rec.onstart?.({});
    return { rec, session: await opening };
}

const codeOf = async (promise: Promise<unknown>): Promise<string> =>
    promise.then(() => 'settled', (error: unknown) => (error instanceof SpeechError ? error.code : `not ours: ${String(error)}`));

beforeEach(() => {
    vi.useFakeTimers();
    FakeRecognition.all = [];
    onText.mockClear();
    aborter = new AbortController();
    vi.stubGlobal('SpeechRecognition', FakeRecognition);
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('the browser’s speech recognition', () => {
    it('is supported where the interface is, prefixed or not', () => {
        expect(browserSpeech().supported()).toBe(true);
        vi.stubGlobal('SpeechRecognition', undefined);
        expect(browserSpeech().supported()).toBe(false);
        vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
        expect(browserSpeech().supported()).toBe(true);
    });

    it('is not offered in Brave, which has the interface and gives up in a quarter of a second', () => {
        vi.stubGlobal('navigator', { userAgent: 'Chrome/159', onLine: true, brave: { isBrave: async () => true } });
        expect(browserSpeech().supported()).toBe(false);
    });

    it('is not supported on a page that may not open the microphone', () => {
        const allowsFeature = vi.fn(() => false);
        vi.stubGlobal('document', { featurePolicy: { allowsFeature } });
        expect(browserSpeech().supported()).toBe(false);
        expect(allowsFeature).toHaveBeenCalledWith('microphone');
        // Nor over plain http, where no browser grants one.
        vi.stubGlobal('document', {});
        vi.stubGlobal('isSecureContext', false);
        expect(browserSpeech().supported()).toBe(false);
        vi.stubGlobal('isSecureContext', true);
        // A browser that cannot say is asked at the click, by the person.
        vi.stubGlobal('document', {});
        expect(browserSpeech().supported()).toBe(true);
    });

    it('starts in the call itself, for a browser that wants the click', () => {
        void browserSpeech().start({ lang: 'fr-FR', signal: aborter.signal, onText, onLevel: () => {}, onClosed: () => {} });
        expect(FakeRecognition.last.start).toHaveBeenCalledTimes(1);
        expect(FakeRecognition.last).toMatchObject({ lang: 'fr-FR', interimResults: true, continuous: true });
    });

    it('does not ask Android for a continuous session, which it repeats itself in', () => {
        vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/144 Mobile', onLine: true });
        void browserSpeech().start({ lang: 'fr-FR', signal: aborter.signal, onText, onLevel: () => {}, onClosed: () => {} });
        expect(FakeRecognition.last.continuous).toBe(false);
    });

    it('gives the whole text each time, and how much of it is settled', async () => {
        const { rec } = await listen();
        rec.says(['on peut', false]);
        expect(onText).toHaveBeenLastCalledWith('on peut', 0);
        rec.says(['on peut se voir', true], [' jeudi', false]);
        expect(onText).toHaveBeenLastCalledWith('on peut se voir jeudi', 'on peut se voir'.length);
        rec.says(['on peut se voir', true], [' jeudi.', true]);
        expect(onText).toHaveBeenLastCalledWith('on peut se voir jeudi.', 'on peut se voir jeudi.'.length);
    });

    it('puts the space a browser leaves out between two results', async () => {
        const { rec } = await listen();
        rec.says(['Bonjour.', true], ['Ça va', false]);
        expect(onText).toHaveBeenLastCalledWith('Bonjour. Ça va', 'Bonjour.'.length);
    });

    it('ends with the text when the browser stops by itself', async () => {
        const { rec, session } = await listen();
        rec.says(['bonjour', true]);
        rec.onend?.({});
        await expect(session.ended).resolves.toBe('bonjour');
    });

    it('waits for the last word after a stop', async () => {
        const { rec, session } = await listen();
        rec.says(['on se voit', false]);
        session.finish();
        expect(rec.stop).toHaveBeenCalledTimes(1);
        rec.says(['on se voit jeudi', true]);
        rec.onend?.({});
        await expect(session.ended).resolves.toBe('on se voit jeudi');
    });

    it('does not wait for ever: a browser that never ends keeps what is on screen', async () => {
        const { rec, session } = await listen();
        rec.says(['on se voit', false]);
        session.finish();
        await vi.advanceTimersByTimeAsync(1500);
        await expect(session.ended).resolves.toBe('on se voit');
        expect(rec.abort).toHaveBeenCalled();
        // And what it says later goes nowhere.
        onText.mockClear();
        rec.says(['on se voit jeudi', true]);
        expect(onText).not.toHaveBeenCalled();
    });

    it('a session gone deaf is told, eight seconds in', async () => {
        const { rec, session } = await listen();
        const code = codeOf(session.ended);
        await vi.advanceTimersByTimeAsync(7900);
        expect(rec.abort).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(100);
        expect(await code).toBe('no-speech');
        expect(rec.abort).toHaveBeenCalled();
    });

    it('is told too where the browser answers the silence with empty results, as Edge does every five seconds', async () => {
        const { rec, session } = await listen();
        const code = codeOf(session.ended);
        const empty: Array<[string, boolean]> = [];
        for (let at = 5000; at < 15_000; at += 5000) {
            await vi.advanceTimersByTimeAsync(5000);
            if (at === 5000) { rec.onsoundstart?.({}); rec.onspeechstart?.({}); }
            empty.push(['', true]);
            rec.says(...empty);
        }
        expect(rec.abort).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(3000);
        expect(await code).toBe('no-speech');
        expect(rec.abort).toHaveBeenCalled();
    });

    it('an empty result first does not cut the words that follow', async () => {
        const { rec, session } = await listen();
        await vi.advanceTimersByTimeAsync(5000);
        rec.onspeechstart?.({});
        rec.says(['', true]);
        await vi.advanceTimersByTimeAsync(6000);
        rec.says(['', true], ['une phrase', false]);
        await vi.advanceTimersByTimeAsync(20_000);
        expect(rec.abort).not.toHaveBeenCalled();
        rec.says(['', true], ['une phrase', true]);
        rec.onend?.({});
        await expect(session.ended).resolves.toBe('une phrase');
    });

    it('waits longer for the only words there are', async () => {
        const { rec, session } = await listen();
        await vi.advanceTimersByTimeAsync(3000);
        session.finish(); // a short sentence, and nothing shown yet
        await vi.advanceTimersByTimeAsync(4000);
        rec.says(['on se voit jeudi', true]);
        rec.onend?.({});
        await expect(session.ended).resolves.toBe('on se voit jeudi');
    });

    it('says so when they never come', async () => {
        const { session } = await listen();
        await vi.advanceTimersByTimeAsync(3000);
        const told = codeOf(session.ended);
        session.finish();
        await vi.advanceTimersByTimeAsync(6000);
        expect(await told).toBe('no-speech');
    });

    it('does not cut a person who took their time, then speaks', async () => {
        const { rec, session } = await listen();
        await vi.advanceTimersByTimeAsync(7000);
        rec.onspeechstart?.({});
        await vi.advanceTimersByTimeAsync(10_000);
        expect(rec.abort).not.toHaveBeenCalled();
        rec.says(['une phrase longue', true]);
        rec.onend?.({});
        await expect(session.ended).resolves.toBe('une phrase longue');
    });

    it('a person who stops at once gets no complaint', async () => {
        const { rec, session } = await listen();
        session.finish();
        rec.onend?.({});
        await expect(session.ended).resolves.toBe('');
    });

    it.each([
        ['not-allowed', 'denied'], ['audio-capture', 'no-microphone'], ['no-speech', 'no-speech'],
        // Safari says the first of these for a refusal, and for a language it does not have.
        ['service-not-allowed', 'denied'], ['language-not-supported', 'language'], ['network', 'network'],
        ['something-new', 'failed'],
    ])('%s before a word is %s', async (error, code) => {
        const { rec, session } = await listen();
        const told = codeOf(session.ended);
        rec.onerror?.({ error });
        expect(await told).toBe(code);
    });

    it('a network that fails twice in a row, before a word, is a browser with no service', async () => {
        const engine = browserSpeech();
        const attempt = async (): Promise<string> => {
            const opening = engine.start({ lang: 'fr-FR', signal: aborter.signal, onText, onLevel: () => {}, onClosed: () => {} });
            const rec = FakeRecognition.last;
            rec.onstart?.({});
            const told = codeOf((await opening).ended);
            rec.onerror?.({ error: 'network' });
            return told;
        };
        expect(await attempt()).toBe('network');
        expect(await attempt()).toBe('unavailable');
        // One result proves there is a service: a cut after it is a cut.
        const opening = engine.start({ lang: 'fr-FR', signal: aborter.signal, onText, onLevel: () => {}, onClosed: () => {} });
        FakeRecognition.last.onstart?.({});
        FakeRecognition.last.says(['bonjour', true]);
        FakeRecognition.last.onend?.({});
        await (await opening).ended;
        expect(await attempt()).toBe('network');
    });

    it('with no microphone plugged in, it says so, whatever the browser calls it', async () => {
        // Seen in the first real trial: the browser answers "network" where there is nothing to listen to.
        const enumerateDevices = vi.fn(async () => [{ kind: 'audiooutput' }]);
        vi.stubGlobal('navigator', { userAgent: 'x', onLine: true, mediaDevices: { enumerateDevices } });
        const engine = browserSpeech();
        const attempt = async (): Promise<string> => {
            const opening = engine.start({ lang: 'fr-FR', signal: aborter.signal, onText, onLevel: () => {}, onClosed: () => {} });
            const rec = FakeRecognition.last;
            rec.onstart?.({});
            const told = codeOf((await opening).ended);
            rec.onerror?.({ error: 'network' });
            rec.onend?.({});
            return told;
        };
        for (let i = 0; i < 3; i++) expect(await attempt()).toBe('no-microphone');
        // Plugged in: a missing service is one again, and the tries without a microphone do not count.
        enumerateDevices.mockResolvedValue([{ kind: 'audioinput' }]);
        expect(await attempt()).toBe('network');
        expect(await attempt()).toBe('unavailable');
        // A browser that will not say what is plugged in changes nothing.
        enumerateDevices.mockRejectedValue(new Error('no'));
        expect(await attempt()).toBe('unavailable');
    });

    it('a refusal before it ever listened rejects the start', async () => {
        const opening = browserSpeech().start({ lang: 'fr-FR', signal: aborter.signal, onText, onLevel: () => {}, onClosed: () => {} });
        const told = codeOf(opening);
        FakeRecognition.last.onerror?.({ error: 'not-allowed' });
        expect(await told).toBe('denied');
    });

    it('a network lost after some words is a network, not a missing service', async () => {
        const { rec, session } = await listen();
        rec.says(['bonjour', true]);
        const told = codeOf(session.ended);
        rec.onerror?.({ error: 'network' });
        expect(await told).toBe('network');
    });

    it('a network missing while the page is offline is a network too', async () => {
        vi.stubGlobal('navigator', { userAgent: 'x', onLine: false });
        const { rec, session } = await listen();
        const told = codeOf(session.ended);
        rec.onerror?.({ error: 'network' });
        expect(await told).toBe('network');
    });

    it('silence after some words is an end, not a failure', async () => {
        const { rec, session } = await listen();
        rec.says(['bonjour', true]);
        rec.onerror?.({ error: 'no-speech' });
        await expect(session.ended).resolves.toBe('bonjour');
    });

    it('a browser that loses the interface, or cannot stop, does not leave the button turning', async () => {
        const { rec, session } = await listen();
        rec.says(['bonjour', true]);
        rec.stop.mockImplementation(() => { throw new DOMException('gone', 'InvalidStateError'); });
        rec.abort.mockImplementation(() => { throw new DOMException('gone', 'InvalidStateError'); });
        session.finish();
        session.finish();
        await expect(session.ended).resolves.toBe('bonjour');
        vi.stubGlobal('SpeechRecognition', undefined);
        expect(await codeOf(browserSpeech().start({ lang: 'fr', signal: aborter.signal, onText, onLevel: () => {}, onClosed: () => {} }))).toBe('unavailable');
    });

    it('dropped before it listened, it does not start', async () => {
        const opening = codeOf(browserSpeech().start({ lang: 'fr-FR', signal: aborter.signal, onText, onLevel: () => {}, onClosed: () => {} }));
        aborter.abort();
        expect(await opening).toBe('failed');
        expect(FakeRecognition.last.abort).toHaveBeenCalled();
    });

    it('a dropped dictation closes the microphone and says nothing more', async () => {
        const { rec } = await listen();
        aborter.abort();
        expect(rec.abort).toHaveBeenCalled();
        rec.says(['bonjour', true]);
        expect(onText).not.toHaveBeenCalled();
    });

    it('a browser that throws at the start is a failure, not a crash', async () => {
        vi.stubGlobal('SpeechRecognition', class extends FakeRecognition {
            override start = vi.fn(() => { throw new DOMException('already started', 'InvalidStateError'); });
        });
        expect(await codeOf(browserSpeech().start({ lang: 'fr', signal: aborter.signal, onText, onLevel: () => {}, onClosed: () => {} }))).toBe('failed');
    });
});
