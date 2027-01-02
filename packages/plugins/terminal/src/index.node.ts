/**
 * `@aparte/plugin-terminal` — the DOM-free entry, for Node and SSR.
 *
 * Everything but the elements: `plainOutput()` gives a tool's handler what the model should read, and
 * `setupTerminal()` registers there as in a page, and draws nothing without a document. `scripts/check-node-import.mjs` asserts this entry imports without a DOM.
 */
export { setupTerminal } from './setup.js';
export type { TerminalSetupOptions } from './setup.js';
export type { AparteCommandRun, CommandMap } from './run.js';
export { plainOutput } from './screen.js';
// The element's TYPE only — `export type` is erased, so this entry stays DOM-free while an
// SSR consumer can still name `AparteTerminal` in a signature.
export type { AparteTerminal, AparteTerminalSource } from './aparte-terminal.js';
export type { AparteShell, AparteShellContext, AparteShellEnd, AparteShellLinkDetail, AparteShellRun } from './aparte-shell.js';

// The element described for a framework wrapper: data only, generated from the manifest.
export { shellElement, terminalElement } from './generated/element-specs.js';
