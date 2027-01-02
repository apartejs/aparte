/**
 * `<aparte-shell>` — a prompt to type commands in, and what they write.
 *
 * It runs nothing: a line goes to `run`, the app's, which writes as it goes and says how it ended. So
 * it stands before a real shell on a server, a container, or a handful of commands of the app's own.
 *
 * Light DOM, like core. What a command writes is drawn as `<aparte-terminal>` draws it.
 */
import { resolveConfig, roleClass, showHidden, subscribeConfigChange } from '@aparte/core';
import { Follow } from './follow.js';
import { Output, type Link } from './output.js';
import { ensureStyles } from './styles.js';
import { word } from './words.js';

/** What a command is given to run with. */
export interface AparteShellContext {
    /** Add to what it wrote. Escapes of a terminal (colours, a line written over) are understood. */
    write(text: string): void;
    /** Aborted when the person stops it, or when the shell leaves the page. */
    readonly signal: AbortSignal;
    /** The folder it runs in, as the prompt shows it. */
    readonly cwd: string;
}

/** How a command ended. */
export interface AparteShellEnd {
    /** `0`, or nothing: it went well. */
    exitCode?: number;
    /** The folder the shell is in now, when it moved. */
    cwd?: string;
}

/** Runs one line. The command goes on until this returns, or its promise settles. */
export type AparteShellRun = (line: string, context: AparteShellContext) => AparteShellEnd | void | Promise<AparteShellEnd | void>;

/** Detail of `aparte-shell-link`. */
export interface AparteShellLinkDetail {
    url: string;
}

/** The exit code of a command a person stopped, as shells give it. */
const STOPPED = 130;

/** An address in what a command writes: up to a space, and without the punctuation of the sentence around it. */
const URLS = /https?:\/\/[^\s"'<>`]*[^\s"'<>`.,;:!?)\]}]/g;
const linksIn = (line: string): Link[] => [...line.matchAll(URLS)].map(({ 0: url, index }) => ({ from: index, to: index + url.length, url }));

/** One line typed, or one text the app wrote. */
class Entry {
    readonly root = part('div', 'entry');
    private readonly _output = document.createElement('div');
    private readonly _lines: Output;
    private _written = '';

    constructor(cwd: string, readonly line: string | null) {
        if (line !== null) {
            const head = part('div', 'line');
            head.append(cwdOf(cwd), part('span', 'command', showHidden(line)));
            this.root.append(head);
        }
        this._output.className = 'aparte-terminal-output';
        this._lines = new Output(this._output, linksIn);
        this.root.append(this._output);
        this._output.hidden = true;
    }

    write(text: string, over = false): void {
        this._written += text;
        this._lines.show(this._written, over);
        this._output.hidden = this._lines.empty;
    }

    /** On a line of its own, whatever was being written. */
    say(text: string): void {
        this.write(`${this._written && !this._written.endsWith('\n') ? '\u001b[0m\n' : ''}${text}`);
    }
}

let made = 0;
function part(tag: string, name: string, text = ''): HTMLElement {
    const el = document.createElement(tag);
    el.className = `aparte-shell-${name}`;
    el.textContent = text;
    return el;
}
/** The folder, before the mark of the prompt (which the sheet draws: it is neither read nor copied). */
const cwdOf = (cwd: string): HTMLElement => part('span', 'cwd', showHidden(cwd));

/** The kit's classes for a button, and ours. */
function dress(button: HTMLButtonElement, look: string): void {
    if (button.className !== look) button.className = look;
}

/** Importable where there is no DOM: the class then extends nothing and is never defined. */
const ElementBase = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/**
 * A terminal to type in: a prompt, what each command writes, and the prompt again. Enter runs the
 * line, the up and down arrows go through the ones before, Ctrl C stops the one that runs, Ctrl L or
 * `clear` empties the screen. An address in what a command writes is a link.
 *
 * It runs nothing by itself. Give it `run`: a function that takes the line, writes as it goes, and
 * says how it ended. Until then there is no prompt.
 *
 * Each one is its own: two of them have two folders and two histories.
 *
 * @element aparte-shell
 *
 * @attr {string} cwd - The folder the prompt shows, and the first command runs in. A command that moves says so when it ends (`{ cwd }`).
 * @attr {boolean} data-busy - Written BY the element while a command runs. Read-only.
 *
 * @fires {CustomEvent<AparteShellLinkDetail>} aparte-shell-link - An address was followed, `{ url }`. Cancelable: `preventDefault()` keeps it from opening in a new tab, and you open it where you like. Bubbles.
 *
 * @example
 * <aparte-shell cwd="~/app"></aparte-shell>
 * <script type="module">
 *   import '@aparte/plugin-terminal';
 *
 *   const shell = document.querySelector('aparte-shell');
 *   shell.run = async (line, { write, signal, cwd }) => {
 *     const response = await fetch('/api/shell', {
 *       method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ line, cwd }), signal,
 *     });
 *     for await (const text of response.body.pipeThrough(new TextDecoderStream())) write(text);
 *     return { exitCode: 0 };
 *   };
 * </script>
 */
export class AparteShell extends ElementBase {
    static get observedAttributes(): string[] { return ['cwd']; }

    private _run: AparteShellRun | null = null;
    private _cwd = '';
    private _log!: HTMLElement;
    private _prompt!: HTMLElement;
    private _input!: HTMLInputElement;
    private _waiting!: HTMLElement;
    private _stop!: HTMLButtonElement;
    private _built = false;
    private _follow: Follow | null = null;
    private _label = '';
    private _unhear: (() => void) | null = null;
    /** The command that runs: what stops it. */
    private _now: (() => void) | null = null;
    private _turn: Promise<unknown> = Promise.resolve();
    /** Moves on at a stop: what waited its turn by then does not run. */
    private _batch = 0;
    private readonly _history: string[] = [];
    /** Where the arrows are in the history; at its end, the line being written. */
    private _at = 0;
    private _draft = '';
    /** The lines of a paste that wait behind the one in the prompt. */
    private _pasted: string[] = [];

    // ─── Public API ───────────────────────────────────────────────────────

    /** Runs a line. `null`: there is no prompt. */
    get run(): AparteShellRun | null { return this._run; }
    set run(run: AparteShellRun | null) {
        this._run = run;
        this._draw();
    }

    /** The folder the next command runs in. */
    get cwd(): string { return this._cwd; }
    set cwd(cwd: string) {
        this._cwd = cwd;
        this._draw();
    }

    /** A command runs. */
    get busy(): boolean { return this._now !== null; }

    /**
     * Run a line as if it had been typed, after what runs already. Resolves its exit code: 130 when it
     * was stopped, or when what it waited for was.
     */
    execute(line: string): Promise<number> {
        const batch = this._batch;
        const mine = this._turn.then(() => (batch === this._batch ? this._start(line) : STOPPED));
        this._turn = mine;
        return mine;
    }

    /** Write in the shell what no command wrote: a greeting, a notice. */
    write(text: string): void {
        this._build();
        this._add(null).write(text, true);
        this._follow?.keep();
    }

    /** Stop the command that runs, and those that wait for its end, as Ctrl C does. */
    stop(): void {
        this._batch++;
        this._now?.();
    }

    /** Empty the screen. What runs goes on. */
    clear(): void {
        this._build();
        for (const entry of [...this._log.children]) if (!this._now || entry !== this._log.lastElementChild) entry.remove();
    }

    /** Go to the prompt. */
    override focus(options?: FocusOptions): void {
        if (this._built) this._input.focus(options);
    }

    // ─── Lifecycle ────────────────────────────────────────────────────────

    connectedCallback(): void {
        ensureStyles();
        this._build();
        if (!this.hasAttribute('role')) this.setAttribute('role', 'region');
        this._unhear = subscribeConfigChange(this, () => this._draw());
        this._draw();
    }

    disconnectedCallback(): void {
        this._unhear?.();
        this._unhear = null;
        // A move takes it out and puts it back: what runs goes on.
        queueMicrotask(() => { if (!this.isConnected) this.stop(); });
    }

    attributeChangedCallback(_name: string, before: string | null, value: string | null): void {
        if (before !== value) this.cwd = value ?? '';
    }

    private _build(): void {
        if (this._built) return;
        this._built = true;
        this.dir = 'ltr';
        this._log = part('div', 'log');
        this._log.setAttribute('role', 'log');
        this._prompt = part('label', 'prompt');
        this._input = document.createElement('input');
        this._input.className = 'aparte-shell-input';
        for (const [name, value] of Object.entries({
            type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go',
        })) this._input.setAttribute(name, value);
        this._prompt.append(cwdOf(''), this._input);
        this._stop = document.createElement('button');
        this._stop.type = 'button';
        this._stop.addEventListener('click', () => { this.stop(); this.focus(); });
        this._waiting = part('div', 'waiting');
        this._waiting.hidden = true;
        this._waiting.id = `aparte-shell-waiting-${++made}`;
        this._input.setAttribute('aria-describedby', this._waiting.id);
        this.append(this._log, this._stop, this._prompt, this._waiting);
        this._follow = new Follow(this);
        this._input.addEventListener('keydown', this._onKey);
        this._input.addEventListener('paste', this._onPaste);
        // Emptied by hand: what was pasted is given up, with the lines behind it.
        this._input.addEventListener('input', () => { if (!this._input.value) this._wait([]); });
        this.addEventListener('click', this._onClick);
        // The keyboard stays in the shell while a command runs: Ctrl C is for it.
        this.addEventListener('keydown', (event) => { if (event.target !== this._input) this._onInterrupt(event); });
    }

    private _draw(): void {
        if (!this._built) return;
        const config = resolveConfig(this);
        const busy = this.busy;
        this.toggleAttribute('data-busy', busy);
        this._prompt.hidden = !this._run;
        this._prompt.firstElementChild!.textContent = showHidden(this._cwd);
        this._input.setAttribute('aria-label', word(config, 'terminalInput'));
        this._stop.hidden = !busy;
        dress(this._stop, `${roleClass(config, 'button', 'root', { size: 'sm' })} aparte-shell-stop`);
        this._stop.textContent = word(config, 'terminalStop');
        const label = word(config, 'terminalShell');
        // The name the page gave it stays.
        if (!this.hasAttribute('aria-labelledby') && (this.getAttribute('aria-label') ?? this._label) === this._label) {
            this._label = label;
            this.setAttribute('aria-label', label);
        }
        this._follow?.keep();
    }

    // ─── Commands ─────────────────────────────────────────────────────────

    private _add(line: string | null): Entry {
        const entry = new Entry(this._cwd, line);
        this._log.append(entry.root);
        return entry;
    }

    private async _start(line: string): Promise<number> {
        this._build();
        for (const old of this._log.querySelectorAll('.aparte-shell-end button')) old.remove();
        if (line.trim() === 'clear') { this.clear(); return 0; }
        const entry = this._add(line);
        if (!line.trim() || !this._run) { this._follow?.keep(); return 0; }
        const abort = new AbortController();
        let over = false;
        const write = (text: string): void => {
            if (over) return;
            entry.write(text);
            this._follow?.keep();
        };
        const stopped = new Promise<'stopped'>((done) => {
            this._now = () => {
                entry.say('^C');
                over = true;
                abort.abort();
                done('stopped');
            };
        });
        this._draw();
        let end: AparteShellEnd | void | 'stopped';
        try {
            end = await Promise.race([Promise.resolve(this._run(line, { write, signal: abort.signal, cwd: this._cwd })), stopped]);
        } catch (error) {
            if (!over) entry.say(`\u001b[31m${error instanceof Error ? error.message : String(error)}\u001b[0m`);
            end = over ? 'stopped' : { exitCode: 1 };
        }
        over = true;
        this._now = null;
        const code = end === 'stopped' ? STOPPED : end?.exitCode ?? 0;
        if (end && end !== 'stopped' && end.cwd !== undefined) this._cwd = end.cwd;
        entry.write('', true);
        if (code !== 0) this._offerAgain(entry, code);
        this._draw();
        return code;
    }

    /** Under the last command, when it failed or was stopped: how, and the same line once more. */
    private _offerAgain(entry: Entry, code: number): void {
        const config = resolveConfig(this);
        const end = part('div', 'end', code === STOPPED ? '' : word(config, 'terminalExit', code));
        const again = document.createElement('button');
        again.type = 'button';
        dress(again, `${roleClass(config, 'button', 'root', { size: 'sm', emphasis: 'quiet' })} aparte-shell-again`);
        again.textContent = word(config, 'terminalAgain');
        again.addEventListener('click', () => { this.focus(); void this.execute(entry.line!); });
        end.append(again);
        entry.root.append(end);
    }

    // ─── The keyboard and the pointer ─────────────────────────────────────

    private readonly _onKey = (event: KeyboardEvent): void => {
        if (event.isComposing) return;
        const input = this._input;
        if (event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === 'l') {
            event.preventDefault();
            this.clear();
        } else if (event.ctrlKey || event.metaKey || event.altKey) this._onInterrupt(event);
        else if (event.key === 'Enter') {
            event.preventDefault();
            // One at a time: what is typed while a command runs waits in the line.
            if (this.busy || event.repeat) return;
            const line = input.value;
            const [next = '', ...rest] = this._pasted;
            // A line of before was sent over one of a paste: that one is next.
            const over = this._pasted.length > 0 && this._at < this._history.length;
            this._setLine(over ? this._draft : next);
            if (!over) this._wait(rest);
            if (line.trim() && this._history[this._history.length - 1] !== line) this._history.push(line);
            this._at = this._history.length;
            void this.execute(line);
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            const to = this._at + (event.key === 'ArrowUp' ? -1 : 1);
            if (to < 0 || to > this._history.length) return;
            if (this._at === this._history.length) this._draft = input.value;
            this._at = to;
            this._setLine(this._history[to] ?? this._draft);
        }
    };

    private _setLine(line: string, caret = line.length): void {
        this._input.value = line;
        this._input.setSelectionRange(caret, caret);
    }

    /** The lines of a paste behind the one in the prompt, shown under it: nothing waits unseen. */
    private _wait(lines: string[]): void {
        this._pasted = lines;
        this._waiting.textContent = lines.map((line) => showHidden(line)).join('\n');
        this._waiting.hidden = lines.length === 0;
    }

    private readonly _onInterrupt = (event: KeyboardEvent): void => {
        if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.key.toLowerCase() !== 'c') return;
        // Something is selected: Ctrl C copies it.
        const { selectionStart, selectionEnd } = this._input;
        if (selectionStart !== selectionEnd || String(this.ownerDocument.getSelection() ?? '')) return;
        event.preventDefault();
        const line = this._input.value;
        if (this._pasted.length > 0 || !this.busy) this._setLine('');
        this._wait([]);
        if (this.busy) { this.stop(); return; }
        this._at = this._history.length;
        this._add(`${line}^C`);
        this._follow?.keep();
    };

    /**
     * Nothing runs on a paste: it may hold more than what was seen when it was copied, and a line with its end would
     * send itself. Of several lines, each waits in the prompt, and its Enter brings the next.
     */
    private readonly _onPaste = (event: ClipboardEvent): void => {
        const text = event.clipboardData?.getData('text/plain') ?? '';
        if (!/[\r\n]/.test(text)) return;
        event.preventDefault();
        const { value, selectionStart, selectionEnd } = this._input;
        const from = selectionStart ?? value.length, before = value.slice(0, from), after = value.slice(selectionEnd ?? from);
        const [first = '', ...rest] = text.split(/\r\n|\r|\n/).filter((line) => line.trim());
        // What stood after the caret stays after what was pasted: at the end of its last line.
        if (rest.length > 0) rest[rest.length - 1] += after;
        this._wait([...rest, ...this._pasted]);
        this._setLine(before + first + (rest.length > 0 ? '' : after), (before + first).length);
        this._at = this._history.length;
    };

    private readonly _onClick = (event: MouseEvent): void => {
        const link = event.target instanceof Element ? event.target.closest('a') : null;
        if (link && this._log.contains(link)) {
            const go = this.dispatchEvent(new CustomEvent<AparteShellLinkDetail>('aparte-shell-link', {
                detail: { url: link.href }, bubbles: true, composed: true, cancelable: true,
            }));
            if (!go) event.preventDefault();
            return;
        }
        // Anywhere in it is its prompt, unless something was selected to be copied.
        if (!(event.target instanceof Element && event.target.closest('button, input')) && !String(this.ownerDocument.getSelection() ?? '')) this.focus({ preventScroll: true });
    };
}

if (typeof customElements !== 'undefined' && !customElements.get('aparte-shell')) customElements.define('aparte-shell', AparteShell);

declare global {
    interface HTMLElementTagNameMap {
        'aparte-shell': AparteShell;
    }
    interface HTMLElementEventMap {
        'aparte-shell-link': CustomEvent<AparteShellLinkDetail>;
    }
}
