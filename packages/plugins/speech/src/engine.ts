/**
 * What turns speech into text, as the button sees it. `browserSpeech()` and
 * `recordedSpeech()` are two; an engine of your own (a socket to a transcription service)
 * is any object of this shape.
 */

/** Why a dictation gave nothing, or stopped. The button says each in the chat's language. */
export type SpeechErrorCode =
    /** The person, or the page's policy, refused the microphone (or the download an engine asked for). */
    | 'denied'
    /** This browser has the interface and no service behind it. The button leaves the page. */
    | 'unavailable'
    /** No microphone, or one another program holds. */
    | 'no-microphone'
    /** Nothing was heard. */
    | 'no-speech'
    /** The engine does not know the language. */
    | 'language'
    /** The engine could not reach its service. */
    | 'network'
    /** Anything else. */
    | 'failed';

/** What an engine rejects with. Any other error reads as `failed`. */
export class SpeechError extends Error {
    readonly code: SpeechErrorCode;
    /** Tries again with what was already said, when the engine still has it. The button offers it. */
    readonly retry?: () => Promise<string>;
    /** The microphone that was listened to, as the system names it: the button says it when nothing was heard. */
    readonly microphone?: string;

    constructor(code: SpeechErrorCode, options: { cause?: unknown; retry?: () => Promise<string>; microphone?: string } = {}) {
        super(`[aparte] dictation: ${code}`, options.cause === undefined ? undefined : { cause: options.cause });
        this.name = 'SpeechError';
        this.code = code;
        if (options.retry) this.retry = options.retry;
        if (options.microphone) this.microphone = options.microphone;
    }
}

export interface SpeechStartOptions {
    /** The language spoken, as a BCP 47 tag (`fr-FR`). */
    lang: string;
    /** Aborted when the dictation is dropped: close the microphone and say nothing more. */
    signal: AbortSignal;
    /**
     * The words so far, the whole of them each time. The first `settled` characters will not
     * change; the rest is drawn as provisional. An engine that only knows the text at the end
     * never calls it.
     */
    onText(text: string, settled: number): void;
    /** How loud the voice is, 0 to 1, for the button's bars. Without it they move evenly. */
    onLevel(level: number): void;
    /** The microphone closed on its own and the text is still on its way. */
    onClosed(): void;
}

export interface SpeechSession {
    /** The text, once there is nothing more to come: after `finish()`, or because the engine stopped by itself. */
    readonly ended: Promise<string>;
    /** Close the microphone, and let `ended` settle with what was said. */
    finish(): void;
}

export interface SpeechEngine {
    /** Whether this browser and this page can run it at all. `false` draws no button. */
    supported(): boolean;
    /** Opens the microphone. Called in the click itself, and resolves once it listens. */
    start(options: SpeechStartOptions): Promise<SpeechSession>;
}

/**
 * Whether this page may open a microphone at all. Not over plain http, in a frame without
 * `allow="microphone"`, nor under a `Permissions-Policy` header that forbids it: nobody can grant
 * it there, so nothing is offered. Only Chromium can say the last two; elsewhere this is `true`, and
 * the browser refuses at the click.
 */
export function mayListen(): boolean {
    if (globalThis.isSecureContext === false) return false;
    const policy = (globalThis.document as { featurePolicy?: { allowsFeature?(name: string): boolean } } | undefined)?.featurePolicy;
    return policy?.allowsFeature?.('microphone') !== false;
}

/** Any failure as a {@link SpeechError}. */
export const asSpeechError = (error: unknown): SpeechError =>
    error instanceof SpeechError ? error : new SpeechError('failed', { cause: error });
