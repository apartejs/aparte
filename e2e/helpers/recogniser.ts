import type { Page } from '@playwright/test';

/** The browser's recogniser, driven from the test: no browser recognises speech in one. */
export async function scriptRecogniser(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const scope = window as unknown as Record<string, unknown>;
        class Recogniser {
            onstart: (() => void) | null = null;
            onresult: ((event: unknown) => void) | null = null;
            onerror: ((event: unknown) => void) | null = null;
            onend: (() => void) | null = null;
            lang = '';
            constructor() { scope['__recogniser'] = this; }
            start(): void { setTimeout(() => this.onstart?.(), 0); }
            stop(): void { setTimeout(() => this.onend?.(), 0); }
            abort(): void { /* nothing follows an abort here */ }
        }
        // A microphone on every machine: with none, as on CI, the button says so rather than what the recogniser said.
        const devices = [{ kind: 'audioinput', label: 'Test microphone', deviceId: 'test', groupId: 'test' }];
        Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { enumerateDevices: async () => devices } });
        scope['SpeechRecognition'] = Recogniser;
        delete scope['webkitSpeechRecognition'];
        scope['__says'] = (...pieces: Array<[string, boolean]>) => {
            (scope['__recogniser'] as Recogniser).onresult?.({
                results: pieces.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal })),
            });
        };
        scope['__fails'] = (error: string) => { (scope['__recogniser'] as Recogniser).onerror?.({ error }); };
    });
}

/** What it has heard so far, as a browser lists it: each piece, and whether it is final. */
export const says = (page: Page, ...pieces: Array<[string, boolean]>): Promise<void> =>
    page.evaluate((list) => { (window as unknown as { __says(...p: unknown[]): void }).__says(...list); }, pieces);

/** The recogniser reports `error`, with the browser's own code for it. */
export const fails = (page: Page, error: string): Promise<void> =>
    page.evaluate((code) => { (window as unknown as { __fails(e: string): void }).__fails(code); }, error);
