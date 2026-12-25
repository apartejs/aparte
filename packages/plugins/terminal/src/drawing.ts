/**
 * One command drawn: its line, then what it writes, one element from the first character to the last.
 * The same drawing under a tool's line and in `<aparte-terminal>`, which differ by their sheet alone.
 */
import { copyText, roleClass, showHidden, type AparteConfig, type AparteToolCallSegment } from '@aparte/core';
import { Follow } from './follow.js';
import type { AparteCommandRun } from './run.js';
import { plainOutput, Screen, type Piece } from './screen.js';
import { ensureStyles } from './styles.js';
import { word } from './words.js';

/** How far a command is. `waiting` and `refused`: it has not run. */
export type RunStatus = 'waiting' | 'running' | 'done' | 'failed' | 'stopped' | 'refused';

/** How long Copy says it copied. */
const CONFIRM_MS = 1500;

export function statusOf(segment: AparteToolCallSegment, run: AparteCommandRun): RunStatus {
    switch (segment.status) {
        case 'awaiting-approval': return 'waiting';
        case 'rejected': return 'refused';
        case 'aborted': return 'stopped';
        case 'failed': return 'failed';
        case 'resolved': return run.exitCode ? 'failed' : 'done';
        default: return segment.queued || segment.deferred?.reason === 'queued' ? 'waiting' : 'running';
    }
}

/** An element of ours: its class, and nothing else. */
function part(tag: string, name: string): HTMLElement {
    const el = document.createElement(tag);
    el.className = `aparte-terminal-${name}`;
    return el;
}
const say = (el: HTMLElement, text: string): void => {
    if (el.textContent !== text) el.textContent = text;
    el.hidden = text === '';
};

function rowOf(line: readonly Piece[]): HTMLElement {
    const row = document.createElement('div');
    // One at a time: a line can hold more pieces than a call takes arguments.
    for (const { text, look } of line) {
        if (!look) { row.append(text); continue; }
        const span = document.createElement('span');
        span.className = look;
        span.textContent = text;
        row.append(span);
    }
    return row;
}

export class RunDrawing {
    readonly root = part('div', 'run');
    private readonly _agent = part('span', 'agent');
    private readonly _cwd = part('span', 'cwd');
    private readonly _command = part('code', 'command');
    private readonly _state = part('span', 'state');
    private readonly _copy = document.createElement('button');
    private readonly _above = part('p', 'above');
    private readonly _none = part('p', 'none');
    private readonly _output = part('div', 'output');
    private readonly _screen = new Screen();
    private readonly _follow: Follow | null;
    /** The lines drawn, and how many came before the first of them. */
    private _rows: HTMLElement[] = [];
    private _gone = 0;
    private _written = '';
    /** The last it had written while it ran. */
    private _live = '';
    private _config: AparteConfig | null = null;
    private _copied = false;

    /** `_scrolls`: what it wrote is a box that scrolls. In a pane, the pane does. */
    constructor(private readonly _scrolls = true) {
        ensureStyles();
        // A command and what it writes read from left to right, in a page that does not.
        this.root.dir = 'ltr';
        this._follow = _scrolls ? new Follow(this._output) : null;
        if (_scrolls) {
            this._output.setAttribute('role', 'log');
            // Read when somebody goes there: said line by line, a build would talk over everything else.
            this._output.setAttribute('aria-live', 'off');
            this._output.tabIndex = 0;
        }
        this._copy.type = 'button';
        this._copy.addEventListener('click', () => this._onCopy());
        const head = part('div', 'head');
        head.append(this._agent, this._cwd, this._command, this._state, this._copy);
        this._output.append(this._above, this._none);
        this.root.append(head, this._output);
    }

    /** `agent`: who ran it, when it is not the one the person talks to. */
    show(run: AparteCommandRun, status: RunStatus, config: AparteConfig, agent = ''): void {
        this._config = config;
        const ran = status !== 'waiting' && status !== 'refused';
        const over = status !== 'running';
        if (this.root.dataset['status'] !== status) this.root.dataset['status'] = status;
        say(this._agent, showHidden(agent, true));
        say(this._cwd, showHidden(run.cwd ?? ''));
        say(this._command, showHidden(run.command));
        this._drawState(run, status, config);
        if (status === 'running') this._live = run.output;
        this._written = ran ? this._outputOf(run, status) : '';
        this._write(over);
        this._output.hidden = !ran;
        // Which command wrote it, for who lands in it from the keyboard.
        if (this._scrolls) this._output.setAttribute('aria-label', this._command.textContent!);
        say(this._none, over && this._rows.length === 0 ? word(config, 'terminalNoOutput') : '');
        this._copy.hidden = this._rows.length === 0;
        this._drawCopy();
        this._follow?.keep();
    }

    /**
     * A tool that threw answers with the one line of its error, which takes the place of what the command
     * had written. That is on the screen, and stays: the error comes after it.
     */
    private _outputOf(run: AparteCommandRun, status: RunStatus): string {
        const { output } = run, live = this._live;
        const threw = status === 'failed' && run.exitCode === undefined && live.trim() !== '' && !output.includes('\n') && !live.includes(output);
        return threw ? `${live.replace(/\r?\n$/, '')}\u001b[0m\n${output}` : output;
    }

    private _drawState(run: AparteCommandRun, status: RunStatus, config: AparteConfig): void {
        const running = status === 'running';
        const text = running ? config.t('toolRunning')
            : status === 'stopped' ? config.t('toolStopped')
            : status === 'failed' ? (run.exitCode ? word(config, 'terminalExit', run.exitCode) : config.t('toolFailed')) : '';
        say(this._state, text);
        this._state.classList.toggle('aparte-shimmer', running);
    }

    private _write(over: boolean): void {
        const from = this._screen.show(this._written, over);
        const { above, lines } = this._screen;
        // The rows that stay: those the screen has not let go of, and that come before what it changed.
        const start = Math.max(0, above - this._gone), end = Math.max(start, from - this._gone);
        this._rows.forEach((row, i) => { if (i < start || i >= end) row.remove(); });
        const stay = this._rows.slice(start, end);
        const fresh = lines.slice(stay.length).map(rowOf);
        this._output.append(...fresh);
        this._rows = stay.concat(fresh);
        this._gone = above;
        say(this._above, above > 0 ? word(this._config!, 'terminalLinesAbove', above) : '');
    }

    private _drawCopy(): void {
        const config = this._config!;
        const look = `${roleClass(config, 'button', 'root', { icon: 'copy', iconOnly: true, size: 'sm' })} aparte-terminal-copy`;
        if (this._copy.className !== look) this._copy.className = look;
        const name = config.t(this._copied ? 'copied' : 'copy');
        if (this._copy.title === name) return;
        this._copy.title = name;
        this._copy.setAttribute('aria-label', name);
        this._copy.innerHTML = config.getIcon(this._copied ? 'check' : 'copy') ?? '';  // safe-text: the icon provider's SVG — markup by contract
    }

    private _onCopy(): void {
        void copyText(plainOutput(this._written)).then(() => {
            this._copied = true;
            this._drawCopy();
            setTimeout(() => { this._copied = false; this._drawCopy(); }, CONFIRM_MS);
        }, () => { /* the clipboard said no: nothing was copied, and nothing says it was */ });
    }
}
