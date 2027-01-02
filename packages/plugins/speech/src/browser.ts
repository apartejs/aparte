/**
 * The browser's own speech recognition (`SpeechRecognition`), as an engine.
 *
 * Where the voice goes is the browser's business: Chrome and Safari may send it to their
 * maker's service, Firefox keeps it on the computer. The guide says so; nothing here can tell.
 */
import { mayListen, SpeechError, type SpeechEngine, type SpeechErrorCode, type SpeechSession, type SpeechStartOptions } from './engine.js';
import { join } from './spacing.js';

/** What of `SpeechRecognition` is used here; TypeScript's own library does not have it. */
interface Recognition {
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    maxAlternatives: number;
    onstart: (() => void) | null;
    onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
    onerror: ((event: { error: string }) => void) | null;
    onend: (() => void) | null;
    onspeechstart: (() => void) | null;
    onsoundstart: (() => void) | null;
    start(): void;
    stop(): void;
    abort(): void;
}

/**
 * No result this long after it began to listen: it will not come. Safari on iOS 27 opens the
 * microphone and then reports nothing at all, not even an end (WebKit bug 321436).
 */
const DEAF_MS = 8000;
/** How long the last word may take after a stop… */
const LAST_WORD_MS = 1500;
/** …and how long the only ones may, when nothing has been shown yet: a short sentence, a slow service. */
const ONLY_WORDS_MS = 6000;
/** Under this, the button was pressed by mistake, and there is nothing to wait for or complain about. */
const SLIP_MS = 1000;

const CODES: Record<string, SpeechErrorCode> = {
    'not-allowed': 'denied',
    // Safari's word for a refusal of its speech service, by the person or by the system.
    'service-not-allowed': 'denied',
    'audio-capture': 'no-microphone',
    'no-speech': 'no-speech',
    'language-not-supported': 'language',
    network: 'network',
};

function recogniser(): (new () => Recognition) | undefined {
    const scope = globalThis as unknown as Record<string, (new () => Recognition) | undefined>;
    return scope['SpeechRecognition'] ?? scope['webkitSpeechRecognition'];
}

/**
 * Brave keeps the interface and closes the service behind it: a dictation there ends on "network"
 * before a word is said. It names itself on `navigator`, so no button is offered; the browsers that
 * do the same and say nothing are found out at the second try.
 */
const isBrave = (): boolean => 'brave' in (globalThis.navigator ?? {});

/** Whether anything here can listen. `true` where the browser will not say. */
async function hasMicrophone(): Promise<boolean> {
    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        return devices.some(({ kind }) => kind === 'audioinput');
    } catch {
        return true;
    }
}

/** Dictation by the browser's own speech recognition. The engine a button uses until you name another. */
export function browserSpeech(): SpeechEngine {
    const service: Service = { silences: 0 };
    return { supported: () => recogniser() !== undefined && !isBrave() && mayListen(), start: (options) => start(options, service) };
}

/** How many times in a row the browser failed to reach its service without a single word. */
interface Service { silences: number }

function start({ lang, signal, onText }: SpeechStartOptions, service: Service): Promise<SpeechSession> {
    // All of it in the call: a browser that asks for the person's click must see it here.
    return new Promise((ready, refuse) => {
        const Recogniser = recogniser();
        if (!Recogniser) {
            refuse(new SpeechError('unavailable'));
            return;
        }
        // One per dictation: a recogniser used twice is where the late events come from.
        const recognition = new Recogniser();
        recognition.lang = lang;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        // Chrome on Android ignores it, and lists the same words again and again when it is set.
        recognition.continuous = !/android/i.test(globalThis.navigator?.userAgent ?? '');

        let text = '';
        let listening = false;
        let since = 0;
        /** Nothing was said that anyone should wait for, or hear about. */
        let slip = false;
        let finishing = false;
        let over = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const calm = (): void => { clearTimeout(timer); timer = undefined; };
        let settle!: (text: string) => void;
        let fail!: (error: SpeechError) => void;
        const ended = new Promise<string>((resolve, reject) => { settle = resolve; fail = reject; });
        // Heard by whoever took the session; a start that was refused hands none.
        ended.catch(() => {});

        /** What an end with no text is worth saying. */
        const nothing = (): SpeechError | undefined => (text || slip ? undefined : new SpeechError('no-speech'));
        const close = (error?: SpeechError): void => {
            if (over) return;
            over = true;
            clearTimeout(timer);
            signal.removeEventListener('abort', drop);
            recognition.onstart = recognition.onresult = recognition.onerror = recognition.onend = null;
            recognition.onspeechstart = recognition.onsoundstart = null;
            const tell = (what: SpeechError): void => { if (listening) fail(what); else refuse(what); };
            if (!error) settle(text);
            else if (text || (error.code !== 'network' && error.code !== 'no-speech')) tell(error);
            else {
                // Not a word: with nothing plugged in, a browser blames its service, or the silence.
                void hasMicrophone().then((plugged) => {
                    if (!plugged) tell(new SpeechError('no-microphone', { cause: error.cause }));
                    // Electron has the interface and no service: it says "network" to the first word,
                    // every time. Once may be a connection that blinked.
                    else if (error.code === 'network' && globalThis.navigator?.onLine !== false && ++service.silences > 1) {
                        tell(new SpeechError('unavailable', { cause: error.cause }));
                    } else tell(error);
                });
            }
        };
        const cut = (error?: SpeechError): void => {
            close(error);
            try { recognition.abort(); } catch { /* it had stopped already */ }
        };
        const drop = (): void => { cut(listening ? undefined : new SpeechError('failed', { cause: signal.reason })); };

        const listenOut = (): void => { timer ??= setTimeout(() => cut(new SpeechError('no-speech')), DEAF_MS); };

        recognition.onstart = () => {
            if (listening) return;
            listening = true;
            since = Date.now();
            listenOut();
            ready({
                ended,
                finish() {
                    if (over || finishing) return;
                    finishing = true;
                    slip = Date.now() - since < SLIP_MS;
                    clearTimeout(timer);
                    timer = setTimeout(() => cut(nothing()), text || slip ? LAST_WORD_MS : ONLY_WORDS_MS);
                    try { recognition.stop(); } catch { cut(); }
                },
            });
        };
        // It hears something: whoever thought for seven seconds is not cut in their first sentence.
        recognition.onspeechstart = recognition.onsoundstart = () => { if (!finishing) calm(); };
        recognition.onresult = ({ results }) => {
            // The whole list, each time: a browser changes what it said, and never says by how much.
            let sure = '';
            let maybe = '';
            for (const result of Array.from(results)) {
                const piece = result[0]?.transcript ?? '';
                if (result.isFinal && !maybe) sure = join(sure, piece);
                else maybe = join(maybe, piece);
            }
            text = join(sure, maybe);
            // Edge answers silence with empty results, one every five seconds: nothing was heard for all that.
            if (text) service.silences = 0;
            if (!finishing && text) calm();
            else if (!finishing) listenOut();
            onText(text, sure.length);
        };
        recognition.onerror = ({ error }) => {
            if (error === 'aborted') return;
            const code = CODES[error] ?? 'failed';
            if (code === 'no-speech') close(nothing());
            else cut(new SpeechError(code, { cause: error }));
        };
        recognition.onend = () => close(nothing());
        signal.addEventListener('abort', drop);
        try {
            recognition.start();
        } catch (error) {
            cut(new SpeechError('failed', { cause: error }));
        }
    });
}
