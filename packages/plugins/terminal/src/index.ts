/**
 * `@aparte/plugin-terminal` — the commands an agent runs, on screen.
 *
 * `setupTerminal` draws a command tool's output under the tool's line in the reply, as the command
 * writes it, and `<aparte-terminal>` lists every command of a conversation beside the chat, to watch.
 * `<aparte-shell>` is the person's own: a prompt to type in. The app runs the commands of all three.
 */
export { AparteTerminal } from './aparte-terminal.js';
export type { AparteTerminalSource } from './aparte-terminal.js';
export { AparteShell } from './aparte-shell.js';
export type { AparteShellContext, AparteShellEnd, AparteShellLinkDetail, AparteShellRun } from './aparte-shell.js';
export { setupTerminal } from './setup.js';
export type { TerminalSetupOptions } from './setup.js';
export type { AparteCommandRun, CommandMap } from './run.js';
export { plainOutput } from './screen.js';

// The element described for a framework wrapper — `createAparteElement(terminalElement)` in React,
// `AparteVueElement<typeof terminalElement>` and `AparteSvelteElement<typeof terminalElement>` in Vue
// and Svelte. Data only, generated from the manifest: it defines nothing.
export { shellElement, terminalElement } from './generated/element-specs.js';
