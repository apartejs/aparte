/**
 * `@aparte/plugin-speech` — dictation: a microphone button for the composer.
 *
 * What the person says is written in the field, where they read it over and send it. The
 * voice becomes text by an engine: the browser's own (`browserSpeech`, the default), or a
 * transcription of the app's (`recordedSpeech`). Importing it defines `<aparte-dictation>`.
 */
export { setupSpeech } from './setup.js';
export type { SpeechSetupOptions } from './setup.js';
export { browserSpeech } from './browser.js';
export { recordedSpeech } from './recorded.js';
export type { SpeechRecording } from './recorded.js';
export { SpeechError } from './engine.js';
export type { SpeechEngine, SpeechErrorCode, SpeechSession, SpeechStartOptions } from './engine.js';
export { AparteDictation } from './aparte-dictation.js';
export type { DictationState } from './aparte-dictation.js';

// The element described for a framework wrapper — `createAparteElement(dictationElement)` in React,
// `AparteVueElement<typeof dictationElement>` and `AparteSvelteElement<typeof dictationElement>` in Vue and
// Svelte. Data only, generated from the manifest: it defines nothing.
export { dictationElement } from './generated/element-specs.js';
