import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordedSpeech, type SpeechRecording } from '../recorded.js';
import { SpeechError, type SpeechSession } from '../engine.js';

class FakeTrack extends EventTarget {
    label = 'Headset Microphone (Wireless Controller)';
    stop = vi.fn();
}

/** A recorder that hands one chunk when it stops, as a browser does without a time slice. */
class FakeRecorder extends EventTarget {
    static last: FakeRecorder;
    static isTypeSupported = vi.fn((type: string) => type.startsWith('audio/webm'));
    state = 'inactive';
    mimeType: string;
    constructor(readonly stream: unknown, readonly options: { mimeType?: string; audioBitsPerSecond?: number }) {
        super();
        this.mimeType = options.mimeType ?? '';
        FakeRecorder.last = this;
    }
    start(): void { this.state = 'recording'; }
    stop(): void {
        if (this.state === 'inactive') throw new DOMException('inactive', 'InvalidStateError');
        this.state = 'inactive';
        queueMicrotask(() => {
            this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob(['voice'], { type: this.mimeType }) }));
            this.dispatchEvent(new Event('stop'));
        });
    }
}

let loudness = 0.2;
let loudnesses: number[] = [];
class FakeAudioContext {
    static state = 'running';
    static closed = 0;
    get state(): string { return FakeAudioContext.state; }
    resume = async (): Promise<void> => {};
    close = async (): Promise<void> => { FakeAudioContext.closed += 1; };
    createMediaStreamSource = () => ({ connect: () => {} });
    createAnalyser = () => ({ fftSize: 0, getFloatTimeDomainData: (into: Float32Array) => { into.fill(loudnesses.shift() ?? loudness); } });
}

let track: FakeTrack;
let getUserMedia: ReturnType<typeof vi.fn>;
let aborter: AbortController;
const onLevel = vi.fn();
const onClosed = vi.fn();
const transcribe = vi.fn<(recording: SpeechRecording) => Promise<string>>();

const listen = (): Promise<SpeechSession> =>
    recordedSpeech(transcribe).start({ lang: 'fr-FR', signal: aborter.signal, onText: () => {}, onLevel, onClosed });
const failure = async (promise: Promise<unknown>): Promise<SpeechError> => promise.then(
    () => { throw new Error('it settled'); },
    (error: unknown) => { if (error instanceof SpeechError) return error; throw error; },
);

beforeEach(() => {
    vi.useFakeTimers();
    loudness = 0.2;
    loudnesses = [];
    FakeAudioContext.state = 'running';
    FakeAudioContext.closed = 0;
    track = new FakeTrack();
    aborter = new AbortController();
    onLevel.mockClear();
    onClosed.mockClear();
    transcribe.mockReset().mockResolvedValue(' on se voit jeudi ');
    getUserMedia = vi.fn(async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('a recording handed to the app', () => {
    it('is supported where the page can open a microphone and record', () => {
        expect(recordedSpeech(transcribe).supported()).toBe(true);
        vi.stubGlobal('navigator', {});
        expect(recordedSpeech(transcribe).supported()).toBe(false);
    });

    it('is not supported on a page that may not open the microphone', () => {
        vi.stubGlobal('document', { featurePolicy: { allowsFeature: () => false } });
        expect(recordedSpeech(transcribe).supported()).toBe(false);
    });

    it('gives the sound, its language and a signal, and takes the text', async () => {
        const session = await listen();
        await vi.advanceTimersByTimeAsync(2000);
        session.finish();
        await expect(session.ended).resolves.toBe('on se voit jeudi');
        const sent = transcribe.mock.calls[0]![0];
        expect(sent.audio.size).toBeGreaterThan(0);
        expect(sent.audio.type).toBe('audio/webm;codecs=opus');
        expect(sent.lang).toBe('fr-FR');
        expect(sent.signal).toBe(aborter.signal);
        expect(FakeRecorder.last.options.audioBitsPerSecond).toBe(32000);
    });

    it('records mp4 where webm is not known', async () => {
        FakeRecorder.isTypeSupported.mockImplementation((type) => type === 'audio/mp4');
        await listen();
        expect(FakeRecorder.last.options.mimeType).toBe('audio/mp4');
        FakeRecorder.isTypeSupported.mockImplementation((type) => type.startsWith('audio/webm'));
    });

    it('closes the microphone before the transcription is asked for', async () => {
        transcribe.mockImplementation(async () => {
            expect(track.stop).toHaveBeenCalled();
            expect(FakeAudioContext.closed).toBe(1);
            return 'ok';
        });
        const session = await listen();
        await vi.advanceTimersByTimeAsync(1000);
        session.finish();
        await expect(session.ended).resolves.toBe('ok');
    });

    it('says how loud the voice is while it listens', async () => {
        const session = await listen();
        await vi.advanceTimersByTimeAsync(500);
        expect(onLevel).toHaveBeenCalled();
        expect(onLevel.mock.lastCall![0]).toBeGreaterThan(0.5);
        session.finish();
        await session.ended;
        onLevel.mockClear();
        await vi.advanceTimersByTimeAsync(500);
        expect(onLevel).not.toHaveBeenCalled();
    });

    it('a slip of the finger sends nothing, and complains of nothing', async () => {
        const session = await listen();
        await vi.advanceTimersByTimeAsync(300);
        session.finish();
        await expect(session.ended).resolves.toBe('');
        expect(transcribe).not.toHaveBeenCalled();
        expect(track.stop).toHaveBeenCalled();
    });

    it('silence is not sent: a model invents a sentence for it', async () => {
        loudness = 0.001;
        const session = await listen();
        await vi.advanceTimersByTimeAsync(3000);
        session.finish();
        const error = await failure(session.ended);
        expect(error.code).toBe('no-speech');
        // Seen in the first real trial: the browser listened to a game controller, not to the headset.
        expect(error.microphone).toBe('Headset Microphone (Wireless Controller)');
        expect(transcribe).not.toHaveBeenCalled();
    });

    it('nor is a silence with a click of the mouse in it', async () => {
        loudness = 0.001;
        loudnesses = [0.001, 0.001, 0.3];
        const session = await listen();
        await vi.advanceTimersByTimeAsync(3000);
        session.finish();
        expect((await failure(session.ended)).code).toBe('no-speech');
        expect(transcribe).not.toHaveBeenCalled();
    });

    it('a sound that cannot be measured leaves nothing open behind it', async () => {
        vi.stubGlobal('AudioContext', class extends FakeAudioContext {
            override createMediaStreamSource = (): never => { throw new DOMException('sample rates differ', 'NotSupportedError'); };
        });
        await listen();
        expect(FakeAudioContext.closed).toBe(1);
    });

    it('is sent all the same where the page cannot measure the sound', async () => {
        loudness = 0;
        FakeAudioContext.state = 'suspended';
        const session = await listen();
        await vi.advanceTimersByTimeAsync(3000);
        session.finish();
        await expect(session.ended).resolves.toBe('on se voit jeudi');
    });

    it.each([
        ['NotAllowedError', 'denied'], ['SecurityError', 'denied'], ['NotFoundError', 'no-microphone'],
        ['NotReadableError', 'no-microphone'], ['OverconstrainedError', 'no-microphone'], ['TypeError', 'failed'],
    ])('%s from the browser is %s', async (name, code) => {
        getUserMedia.mockRejectedValue(new DOMException('no', name));
        expect((await failure(listen())).code).toBe(code);
    });

    it('dropped while the browser asks for the microphone, opens none', async () => {
        let grant!: (stream: unknown) => void;
        getUserMedia.mockReturnValue(new Promise((resolve) => { grant = resolve; }));
        const opening = failure(listen());
        aborter.abort();
        grant({ getTracks: () => [track], getAudioTracks: () => [track] });
        await opening;
        expect(track.stop).toHaveBeenCalled();
    });

    it('dropped while it listens, closes the microphone and sends nothing', async () => {
        await listen();
        await vi.advanceTimersByTimeAsync(2000);
        aborter.abort();
        await vi.advanceTimersByTimeAsync(0);
        expect(track.stop).toHaveBeenCalled();
        expect(transcribe).not.toHaveBeenCalled();
    });

    it('keeps the recording when the transcription fails, and sends the same one again', async () => {
        transcribe.mockRejectedValueOnce(new Error('500: secret stack trace'));
        const session = await listen();
        await vi.advanceTimersByTimeAsync(2000);
        session.finish();
        const error = await failure(session.ended);
        expect(error.code).toBe('failed');
        expect(error.message).not.toContain('secret');
        await expect(error.retry!()).resolves.toBe('on se voit jeudi');
        expect(transcribe.mock.calls[1]![0].audio).toBe(transcribe.mock.calls[0]![0].audio);
    });

    it('an answer that is not a text is a failure to try again, not words', async () => {
        transcribe.mockResolvedValueOnce(undefined as unknown as string);
        const session = await listen();
        await vi.advanceTimersByTimeAsync(2000);
        session.finish();
        const error = await failure(session.ended);
        expect(error.code).toBe('failed');
        expect(error.retry).toBeTypeOf('function');
    });

    it('an empty text is nothing heard', async () => {
        transcribe.mockResolvedValueOnce('  ');
        const session = await listen();
        await vi.advanceTimersByTimeAsync(2000);
        session.finish();
        expect((await failure(session.ended)).code).toBe('no-speech');
    });

    it.each(['constructor', 'start'])('a recorder that throws in its %s leaves no microphone open', async (where) => {
        vi.stubGlobal('MediaRecorder', class extends FakeRecorder {
            constructor(stream: unknown, options: object) {
                super(stream, options);
                if (where === 'constructor') throw new DOMException('no codec', 'NotSupportedError');
            }
            override start(): void { throw new DOMException('no', 'InvalidStateError'); }
        });
        expect((await failure(listen())).code).toBe('failed');
        expect(track.stop).toHaveBeenCalled();
    });

    it('a recorder that had stopped already still hands over what it heard', async () => {
        const session = await listen();
        await vi.advanceTimersByTimeAsync(2000);
        FakeRecorder.last.stop = () => { throw new DOMException('inactive', 'InvalidStateError'); };
        session.finish();
        await expect(session.ended).resolves.toBe('on se voit jeudi');
        expect(track.stop).toHaveBeenCalled();
    });

    it('a recorder that stops before anyone asked says so, and transcribes', async () => {
        const session = await listen();
        await vi.advanceTimersByTimeAsync(2000);
        FakeRecorder.last.stop();
        await expect(session.ended).resolves.toBe('on se voit jeudi');
        expect(onClosed).toHaveBeenCalledTimes(1);
        expect(track.stop).toHaveBeenCalled();
    });

    it('records where the page has no way to measure sound', async () => {
        vi.stubGlobal('AudioContext', class { constructor() { throw new Error('no audio'); } });
        const session = await listen();
        await vi.advanceTimersByTimeAsync(2000);
        session.finish();
        await expect(session.ended).resolves.toBe('on se voit jeudi');
    });

    it('stops by itself after ten minutes, and transcribes what it has', async () => {
        const session = await listen();
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(onClosed).toHaveBeenCalledTimes(1);
        await expect(session.ended).resolves.toBe('on se voit jeudi');
    });

    it('a microphone unplugged ends it the same way', async () => {
        const session = await listen();
        await vi.advanceTimersByTimeAsync(2000);
        track.dispatchEvent(new Event('ended'));
        expect(onClosed).toHaveBeenCalledTimes(1);
        await expect(session.ended).resolves.toBe('on se voit jeudi');
    });
});
