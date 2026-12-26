/**
 * `setupTerminal()` — a command tool's output under its line in the reply, as the command writes it.
 *
 * The app runs the command: a tool of its own writes with `context.run.output(text)`, and answers.
 * The row keeps everything core gives it, and what it holds behind its line is the command and what
 * it wrote: the same row in every framework and every state. Said through a tool-line provider, which
 * comes after the app's own words for its tool and leaves nothing behind when it is taken off.
 *
 * DOM-free at import: an element is made only when a chat draws a call, in a browser. On a server the
 * setup registers the same provider and draws nothing.
 */
import { aparteGlobalConfig, contextConfig, type AparteConfig, type AparteToolCallSegment, type AparteToolMatcher } from '@aparte/core';
import { RunDrawing, statusOf } from './drawing.js';
import { readRun, type AparteCommandRun, type CommandMap } from './run.js';
import { word } from './words.js';

/** How an app shows the commands its agent runs. */
export interface TerminalSetupOptions {
    /** The tool (or tools) that run a command: a name, a pattern, or a list. */
    tool: AparteToolMatcher | AparteToolMatcher[];
    /**
     * Reads the command and what it wrote from the call. Left out: `command` or `cmd` in the input, then the words of `args`;
     * `output`, or `stdout` and `stderr`, and `exitCode` in the structured result, else the result as text.
     * Return `null` for a call that ran no command.
     */
    map?: CommandMap;
    /** `true`: every command opened under its line. `false`: closed until the reader opens it. Left out: closed, except a command that failed. */
    open?: boolean;
}

interface Setup { matchers: AparteToolMatcher[]; read: CommandMap; open: boolean | undefined }
type LineProvider = Parameters<AparteConfig['registerToolLineProvider']>[0];
/**
 * Every setup of a config, behind the one provider that answers for them: the last set up is asked first,
 * under a tool's line as in the pane.
 */
interface Installed { setups: Setup[]; entry?: LineProvider; release(): void }
const installed = new WeakMap<AparteConfig, Installed>();
/** By the provider as the config holds it. One that is not there any more (`config.reset()`) answers nobody. */
const byEntry = new WeakMap<LineProvider, Installed>();

const names = (matcher: AparteToolMatcher, tool: string): boolean => matcher === '*' || (typeof matcher === 'string' ? matcher === tool : tool.search(matcher) !== -1);

function answer({ setups }: Installed, segment: AparteToolCallSegment): { run: AparteCommandRun; setup: Setup } | undefined {
    const tool = segment.toolCall?.name ?? '';
    for (const setup of setups) {
        const run = setup.matchers.some((matcher) => names(matcher, tool)) ? setup.read(segment) : null;
        if (run) return { run, setup };
    }
    return undefined;
}

/** The command a call ran, for the chats on this config; `null` when no setup reads one. */
export function runOf(segment: AparteToolCallSegment, config: AparteConfig): AparteCommandRun | null {
    for (const provider of config.getToolLineProviders()) {
        const found = byEntry.get(provider);
        if (found) return answer(found, segment)?.run ?? null;
    }
    return null;
}

/** Whoever shows commands elsewhere than under their line, told when a call of any chat moved. */
export const watchers = new Set<() => void>();

/** `map`, held to what it promises: one that throws draws nothing, and is said once. */
function safely(map: CommandMap): CommandMap {
    let warned = false;
    return (segment) => {
        try {
            const run = map(segment);
            return run ? { ...run, command: String(run.command ?? ''), output: String(run.output ?? '') } : null;
        } catch (error) {
            if (!warned) console.warn('[aparte-terminal] the map of setupTerminal threw:', error);
            warned = true;
            return null;
        }
    };
}

/** The drawing each row holds, by the element it handed to the row. Weak: it lives in its row, and goes with it. */
const drawings = new WeakMap<HTMLElement, { drawing: RunDrawing; opened: boolean }>();

/** The provider of a config's lines: the command, how it ended, and what is behind the line. */
function lineProvider(all: Installed): LineProvider {
    const details = (segment: AparteToolCallSegment, held?: HTMLElement): HTMLElement | string => {
        const found = typeof document === 'undefined' ? undefined : answer(all, segment);
        if (!found) return '';
        const { run, setup } = found;
        let at = held && drawings.get(held);
        if (!at) {
            at = { drawing: new RunDrawing(), opened: false };
            drawings.set(at.drawing.root, at);
        }
        const { root } = at.drawing;
        const status = statusOf(segment, run);
        at.drawing.show(run, status, contextConfig());
        // Once: a reader who closed it has read it.
        if (!at.opened && (setup.open ?? status === 'failed')) {
            at.opened = true;
            queueMicrotask(() => { const row = root.closest('details'); if (row) row.open = true; });
        }
        return root;
    };
    return (segment) => {
        const run = answer(all, segment)?.run;
        const config = contextConfig();
        return run && {
            icon: 'terminal', target: run.command, asked: word(config, 'terminalThisCommand'),
            note: run.exitCode ? word(config, 'terminalExit', run.exitCode) : '', details,
        };
    };
}

/** The setups of `config` changed: its provider is a new one, so the rows on screen are drawn again. */
function install(config: AparteConfig, all: Installed): void {
    all.release();
    all.release = () => {};
    all.entry = undefined;
    if (all.setups.length > 0) {
        const release = config.registerToolLineProvider(lineProvider(all));
        // The last one in, as the config keeps it.
        all.entry = config.getToolLineProviders().at(-1)!;
        byEntry.set(all.entry, all);
        const deafen = config.observeRunEvents((event) => { if (event.type.startsWith('tool-')) for (const tell of [...watchers]) tell(); });
        all.release = () => { release(); deafen(); };
    }
    for (const tell of [...watchers]) tell();
}

/**
 * Show what a command tool runs, and what it writes, under the tool's line in the reply. Returns the
 * function that takes it off again.
 *
 * What you say of the tool with `registerToolDisplay` wins, before or after: its label, its icon, its
 * summary, and a `details` function of your own. Several setups on one config are asked from the last;
 * one whose `map` returns `null` leaves the call to the next.
 *
 * @example
 * setupTerminal({ tool: 'run_command' });
 */
export function setupTerminal(options: TerminalSetupOptions, config: AparteConfig = aparteGlobalConfig): () => void {
    let all = installed.get(config);
    // None yet, or the config was reset since: what was set up on it went with the rest.
    if (!all || !all.entry || !config.getToolLineProviders().includes(all.entry)) installed.set(config, (all = { setups: [], release: () => {} }));
    const mine = all;
    const setup: Setup = { matchers: Array.isArray(options.tool) ? options.tool : [options.tool], read: safely(options.map ?? readRun), open: options.open };
    mine.setups = [setup, ...mine.setups];
    install(config, mine);
    return () => {
        if (!mine.setups.includes(setup)) return;
        mine.setups = mine.setups.filter((other) => other !== setup);
        install(config, mine);
    };
}
