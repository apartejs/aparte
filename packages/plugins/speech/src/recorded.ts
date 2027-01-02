/**
 * An engine of the app's: the voice is recorded here, and a function of yours turns the
 * recording into text (your server, a transcription service, a model in the page).
 */
import { mayListen, SpeechError, type SpeechEngine, type SpeechSession, type SpeechStartOptions } from './engine.js';

export interface SpeechRecording {
    /** The sound: `audio/webm` with Opus, or `audio/mp4` where the browser does not write webm. */
    audio: Blob;
    /** The language the person speaks, as a BCP 47 tag. A hint: most services find it alone. */
    lang: string;
    /** Aborted when the dictation is dropped. Hand it to `fetch`. */
    signal: AbortSignal;
}

const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
/** Speech needs no more, and ten minutes of it stay under 3 MB. */
const BITS_PER_SECOND = 32_000;
/** A microphone left open by mistake closes. */
const LONGEST_MS = 10 * 60_000;
/** Under this, the button was pressed by mistake. */
const SHORTEST_MS = 500;
const LEVEL_EVERY_MS = 80;
/** The loudness of a quiet room, once the browser has levelled it. */
const FLOOR = 0.01;
/** A click of the mouse passes the floor once; a voice stays over it. */
const VOICED_TIMES = 2;
/** Speech sits around 0.05 to 0.2: spread over the bars' height. */
const GAIN = 6;

const DENIED = new Set(['NotAllowedError', 'SecurityError']);
const NO_MICROPHONE = new Set(['NotFoundError', 'NotReadableError', 'OverconstrainedError']);

function refused(error: unknown): SpeechError {
    const name = (error as { name?: string } | null)?.name ?? '';
    const code = DENIED.has(name) ? 'denied' : NO_MICROPHONE.has(name) ? 'no-microphone' : 'failed';
    return new SpeechError(code, { cause: error });
}

/** Reads how loud `stream` is, where the page may. `silent()` is `false` where it cannot tell. */
function meter(stream: MediaStream, onLevel: (level: number) => void): { silent(): boolean; close(): void } {
    let measured = 0;
    let voiced = 0;
    let context: AudioContext | undefined;
    const shut = (): void => { void context?.close().catch(() => {}); };
    try {
        context = new AudioContext();
        // iOS opens one suspended after a wait, and may keep it so: the recording does not need it.
        void context.resume().catch(() => {});
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        context.createMediaStreamSource(stream).connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        const timer = setInterval(() => {
            if (context?.state !== 'running') return;
            analyser.getFloatTimeDomainData(samples);
            const loudness = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
            measured += 1;
            if (loudness >= FLOOR) voiced += 1;
            onLevel(Math.min(1, loudness * GAIN));
        }, LEVEL_EVERY_MS);
        return {
            silent: () => measured > 0 && voiced < VOICED_TIMES,
            close() {
                clearInterval(timer);
                shut();
            },
        };
    } catch {
        shut();
        return { silent: () => false, close: () => {} };
    }
}

/**
 * Dictation by a transcription of yours. The words arrive once the person has finished.
 *
 * @example
 * setupSpeech({
 *   engine: recordedSpeech(async ({ audio, lang, signal }) => {
 *     const response = await fetch(`/api/transcribe?lang=${lang}`, { method: 'POST', body: audio, signal });
 *     if (!response.ok) throw new Error(`transcription: ${response.status}`);
 *     return (await response.json()).text;
 *   }),
 * });
 */
export function recordedSpeech(transcribe: (recording: SpeechRecording) => Promise<string>): SpeechEngine {
    return {
        supported: () => typeof MediaRecorder !== 'undefined' && typeof globalThis.navigator?.mediaDevices?.getUserMedia === 'function' && mayListen(),
        start: (options) => record(transcribe, options),
    };
}

async function record(
    transcribe: (recording: SpeechRecording) => Promise<string>,
    { lang, signal, onLevel, onClosed }: SpeechStartOptions,
): Promise<SpeechSession> {
    let stream: MediaStream;
    try {
        stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
    } catch (error) {
        throw refused(error);
    }
    const hangUp = (): void => { for (const track of stream.getTracks()) track.stop(); };
    if (signal.aborted) {
        hangUp();
        throw new SpeechError('failed', { cause: signal.reason });
    }

    const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
    let recorder: MediaRecorder;
    try {
        recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: BITS_PER_SECOND });
    } catch (error) {
        hangUp();
        throw new SpeechError('failed', { cause: error });
    }
    const chunks: Blob[] = [];
    const sound = meter(stream, onLevel);
    const since = Date.now();
    let length = 0;

    let settle!: (text: string | Promise<string>) => void;
    const ended = new Promise<string>((resolve) => { settle = resolve; });
    ended.catch(() => {});

    // Named, because the one a browser listens to by default is often not the one in front of the person.
    const microphone = stream.getAudioTracks()[0]?.label;
    const silence = (): SpeechError => new SpeechError('no-speech', microphone ? { microphone } : {});

    const send = async (audio: Blob): Promise<string> => {
        let text: unknown;
        try {
            text = await transcribe({ audio, lang, signal });
            if (typeof text !== 'string') throw new TypeError(`the transcription is not a text: ${typeof text}`);
        } catch (error) {
            // For the developer: what a server said is not for the person who speaks.
            if (!signal.aborted) console.warn('[aparte] the transcription failed:', error);
            throw new SpeechError('failed', { cause: error, retry: () => send(audio) });
        }
        const words = (text as string).trim();
        if (!words) throw silence();
        return words;
    };
    const whatWasSaid = async (): Promise<string> => {
        if (signal.aborted || length < SHORTEST_MS) return '';
        if (sound.silent()) throw silence();
        return send(new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' }));
    };

    let stopped = false;
    const stop = (): void => {
        if (stopped) return;
        stopped = true;
        length = Date.now() - since;
        clearTimeout(limit);
        signal.removeEventListener('abort', stop);
        try { recorder.stop(); } catch { over(); }
    };
    const over = (): void => {
        // A recorder whose microphone went away stops before anyone asked it to.
        if (!stopped) {
            stopped = true;
            length = Date.now() - since;
            clearTimeout(limit);
            onClosed();
        }
        // First the microphone: its light goes out before anything is sent.
        hangUp();
        sound.close();
        settle(whatWasSaid());
    };
    const stopAlone = (): void => {
        if (stopped) return;
        onClosed();
        stop();
    };
    const limit = setTimeout(stopAlone, LONGEST_MS);
    recorder.addEventListener('dataavailable', (event) => { if (event.data.size) chunks.push(event.data); });
    recorder.addEventListener('stop', over, { once: true });
    for (const track of stream.getAudioTracks()) track.addEventListener('ended', stopAlone, { once: true });
    signal.addEventListener('abort', stop);
    try {
        recorder.start();
    } catch (error) {
        clearTimeout(limit);
        signal.removeEventListener('abort', stop);
        hangUp();
        sound.close();
        throw new SpeechError('failed', { cause: error });
    }
    return { ended, finish: stop };
}
