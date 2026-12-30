/** Which engine the dictation of a chat runs on. */
import { aparteGlobalConfig, type AparteConfig } from '@aparte/core';
import { browserSpeech } from './browser.js';
import type { SpeechEngine } from './engine.js';

export interface SpeechSetupOptions {
    /** What turns the voice into text. Default: {@link browserSpeech}. */
    engine: SpeechEngine;
}

const engines = new WeakMap<AparteConfig, SpeechEngine>();
const heard = new Set<() => void>();
/** Engines that turned out to have no service behind them: no button is drawn for one twice. */
const gone = new WeakSet<SpeechEngine>();
const byDefault = browserSpeech();

const tell = (): void => { for (const listener of [...heard]) listener(); };

/**
 * Name the engine of `<aparte-dictation>`. Without it, the browser's own speech recognition.
 *
 * On `config`, the global one by default: a chat with a config of its own uses its engine, then
 * the global one's, so naming an engine for the page never leaves one chat on the browser's.
 *
 * @returns a function that takes it back.
 */
export function setupSpeech(options: SpeechSetupOptions, config: AparteConfig = aparteGlobalConfig): () => void {
    const { engine } = options;
    engines.set(config, engine);
    tell();
    return () => {
        if (engines.get(config) !== engine) return;
        engines.delete(config);
        tell();
    };
}

/** The engine a chat with this config dictates with. */
export const engineOf = (config: AparteConfig): SpeechEngine =>
    engines.get(config) ?? engines.get(aparteGlobalConfig) ?? byDefault;

/** Whether to draw a button for it: it can run here, and has not proved otherwise. */
export function runsHere(engine: SpeechEngine): boolean {
    try {
        return !gone.has(engine) && engine.supported();
    } catch {
        return false;
    }
}

/** This engine cannot run in this browser after all. */
export function retire(engine: SpeechEngine): void {
    gone.add(engine);
    tell();
}

/** Called when an engine is named, taken back or retired. */
export function onEngineChange(listener: () => void): () => void {
    heard.add(listener);
    return () => { heard.delete(listener); };
}
