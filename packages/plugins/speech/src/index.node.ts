/**
 * `@aparte/plugin-speech` — the DOM-free entry, for Node and SSR.
 *
 * Everything but the element, which needs a document: naming an engine is harmless on a server,
 * and neither engine touches the browser before it is started. `scripts/check-node-import.mjs`
 * asserts this entry keeps importing without a DOM.
 */
export { setupSpeech } from './setup.js';
export type { SpeechSetupOptions } from './setup.js';
export { browserSpeech } from './browser.js';
export { recordedSpeech } from './recorded.js';
export type { SpeechRecording } from './recorded.js';
export { SpeechError } from './engine.js';
export type { SpeechEngine, SpeechErrorCode, SpeechSession, SpeechStartOptions } from './engine.js';
// The element's TYPE only — `export type` is erased, so this entry stays DOM-free while
// an SSR consumer on node16/nodenext can still name `AparteDictation` in a signature.
export type { AparteDictation, DictationState } from './aparte-dictation.js';

// The element described for a framework wrapper: data only, generated from the manifest.
export { dictationElement } from './generated/element-specs.js';
