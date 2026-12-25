/**
 * What a command writes, as the lines a terminal would show: colours and styles as names, a
 * carriage return that writes over its line, everything else a terminal understands dropped. No
 * DOM here, and no value of the command's anywhere but in a piece's text.
 */
import { showHidden } from '@aparte/core';

/** A stretch of a line written alike: its text, as a person reads it, and its classes. */
export interface Piece { text: string; look: string }

interface Style { ink?: string; ground?: string; bold?: boolean; dim?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; inverse?: boolean }

const ESC = '\u001b';
/** The eight colours of a terminal, by their number. */
const NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
/** Around the wheel, in degrees: where each stops being the name a person gives it. */
const WHEEL: [number, string][] = [[20, 'red'], [75, 'yellow'], [165, 'green'], [200, 'cyan'], [262, 'blue'], [345, 'magenta'], [360, 'red']];
const LEVELS = [0, 95, 135, 175, 215, 255];
/** Lines kept on the screen. */
const KEPT = 5000;
/** How far a command may move along a line that is not that long. */
const FAR = 1000;
/** Pieces in one line: past that, the rest of it is written plain. */
const PIECES = 1000;
/** An escape that has not ended by then never will: it is text. */
const LONGEST = 2048;
/** While a command runs, core keeps the last 100,000 characters: from about there, the beginning goes. */
const SLIDES = 90_000;

/**
 * In turn: a control sequence; a title or a link, which end with a bell or an ST; a device's string;
 * any other escape; an end of line; what moves along the line; a bell; text; an escape that is none.
 *
 * A title, a link and a device's string are dropped while they are one short line. Past that they are
 * text like the rest: the model reads all of it, and a person must see what it was told.
 */
// eslint-disable-next-line no-control-regex -- reading them is what this file is for
const TOKEN = /\x1b\[([0-?]*)[ -/]*([@-~])|\x1b\][^\x07\x1b\n]{0,2048}(?:\x07|\x1b\\)|\x1b[PX^_][^\x1b\n]{0,2048}\x1b\\|\x1b(?![[\]PX^_])[ -/]*[0-~]|\r?\n|[\r\x07\x08]|[^\x1b\r\n\x07\x08]+|[^]/g;
/** The same, cut before its end. */
// eslint-disable-next-line no-control-regex
const CUT = /\x1b(?:\[[0-?]*[ -/]*|\][^\x07\x1b\n]*\x1b?|[PX^_][^\x1b\n]*\x1b?|[ -/]*)$/;

/**
 * The nearest of the eight. A colour the command chose by its numbers was chosen for one ground, and
 * reads on it alone: ours read on every one.
 */
function nearest(r: number, g: number, b: number): string {
    const max = Math.max(r, g, b), spread = max - Math.min(r, g, b);
    if (!(spread > Math.max(24, max * 0.2))) return max < 200 ? 'black' : 'white';
    const at = max === r ? (g - b) / spread : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
    return WHEEL.find(([end]) => ((at + 6) % 6) * 60 < end)![1];
}
/** One of the 256. */
function numbered(n: number): string {
    if (n < 16) return NAMES[n % 8]!;
    if (n > 231) return nearest(8 + (n - 232) * 10, 8 + (n - 232) * 10, 8 + (n - 232) * 10);
    const c = n - 16;
    return nearest(LEVELS[Math.floor(c / 36)]!, LEVELS[Math.floor(c / 6) % 6]!, LEVELS[c % 6]!);
}

/** `style` after the codes of one `ESC[…m`. */
function restyle(style: Style, params: string): Style {
    let s: Style = { ...style };
    const codes = params.split(';');
    for (let i = 0; i < codes.length; i++) {
        // `4:3`, `38:2::255:0:0`: one code, its own parts behind colons.
        const [n = 0, ...parts] = codes[i]!.split(':').map(Number);
        const key = n === 38 ? 'ink' : 'ground';
        if (n === 38 || n === 48) {
            const at = parts.length > 0 ? parts : codes.slice(i + 1, i + 5).map(Number);
            const [r = 0, g = 0, b = 0] = parts.length > 0 ? at.slice(-3) : at.slice(1);
            if (at[0] === 5) s[key] = numbered((parts.length > 0 ? at.at(-1) : at[1]) ?? 0);
            else if (at[0] === 2) s[key] = nearest(r, g, b);
            if (parts.length === 0) i += at[0] === 5 ? 2 : 4;
        } else if (n === 0) s = {};
        else if (n === 1) s.bold = true;
        else if (n === 2) s.dim = true;
        else if (n === 3) s.italic = true;
        else if (n === 4) s.underline = parts[0] !== 0;
        else if (n === 7) s.inverse = true;
        else if (n === 9) s.strike = true;
        else if (n === 22) s.bold = s.dim = false;
        else if (n === 23) s.italic = false;
        else if (n === 24) s.underline = false;
        else if (n === 27) s.inverse = false;
        else if (n === 29) s.strike = false;
        else if (n === 39) delete s.ink;
        else if (n === 49) delete s.ground;
        else if ((n >= 30 && n < 38) || (n >= 90 && n < 98)) s.ink = NAMES[n % 10]!;
        else if ((n >= 40 && n < 48) || (n >= 100 && n < 108)) s.ground = NAMES[n % 10]!;
    }
    return s;
}

/** The classes of a style. On a ground of its own the text is the ink: two colours of the command's could be the same one. */
function lookOf(s: Style): string {
    const ground = s.inverse ? s.ink ?? 'ink' : s.ground;
    return [ground ? `on-${ground}` : s.inverse ? s.ground : s.ink, s.bold && 'bold', s.dim && 'dim', s.italic && 'italic', s.underline && 'underline', s.strike && 'strike']
        .filter(Boolean).map((name) => `aparte-terminal-${String(name)}`).join(' ');
}

/** How much of the end of `before` is the beginning of `text`: a text that grows lets go of its beginning. */
function shared(before: string, text: string): number {
    if (text.length <= 200) return 0;
    const start = text.slice(0, 200);
    // Output repeats itself: the first place that looks like the beginning may not be it.
    for (let at = before.indexOf(start); at !== -1; at = before.indexOf(start, at + 1)) {
        if (text.startsWith(before.slice(at))) return before.length - at;
    }
    return 0;
}

export class Screen {
    /** The lines kept, the last one still being written. */
    lines: Piece[][] = [];
    /** How many came before them. */
    above = 0;
    private _written = '';
    /** An escape whose end has not come. */
    private _rest = '';
    private _style: Style = {};
    private _look = '';
    // The line being written: a character, its look, and where the next one goes.
    private _chars: string[] = [];
    private _looks: string[] = [];
    private _at = 0;
    /** The line being written is the last of `lines`. */
    private _open = false;

    constructor(private readonly _kept = KEPT) {}

    /**
     * The whole text so far. Only what is new is read; a text that is not the one before, longer,
     * starts over. `over`: the command has ended, nothing more is waited for.
     *
     * Returns the number of the first line that changed, `above` counted.
     */
    show(said: string, over: boolean): number {
        // A result is often what was written, its last blank lines cut: the same text.
        const text = this._written.startsWith(said) && this._written.slice(said.length).trim() === '' ? this._written : said;
        let from = this._written.length;
        if (this._written === '' || !text.startsWith(this._written)) {
            from = shared(this._written, text);
            // It wrote more than is kept since the last time: what is on the screen came before, all the same.
            if (from === 0 && !over && this._written.length > SLIDES && text.length > SLIDES) this._end();
            else if (from === 0) {
                this._clear();
                from = this._skip(text);
            }
        }
        const line = this.above + this.lines.length - (this._open ? 1 : 0);
        this._written = text;
        this._write(this._rest + text.slice(from), over);
        return line;
    }

    /** Of a text read whole, where the lines it will keep begin: the others would be read to be let go of. */
    private _skip(text: string): number {
        let at = text.length;
        for (let n = 0; n <= this._kept && at > 0; n++) at = text.lastIndexOf('\n', at - 1);
        if (at <= 0) return 0;
        this.above = text.slice(0, at).split('\n').length;
        return at + 1;
    }

    private _clear(): void {
        this.lines = [];
        this.above = 0;
        this._rest = '';
        this._style = {};
        this._look = '';
        this._chars = [];
        this._looks = [];
        this._at = 0;
        this._open = false;
    }

    private _write(text: string, over: boolean): void {
        const cut = over ? null : CUT.exec(text);
        const waits = cut !== null && cut[0].length < LONGEST;
        this._rest = waits ? cut[0] : '';
        for (const [said, params = '', act] of (waits ? text.slice(0, cut.index) : text).matchAll(TOKEN)) {
            if (said.endsWith('\n')) this._end();
            else if (said === '\r') this._at = 0;
            else if (said === '\b') this._at = Math.max(0, this._at - 1);
            else if (said === '\u0007') continue;
            else if (act !== undefined) this._act(act, params);
            else if (said[0] !== ESC || said.length === 1) this._put(said);
        }
        this._draw();
    }

    /** A control sequence: a style, an erased line, a move along it. Every other one is dropped. */
    private _act(act: string, params: string): void {
        const n = parseInt(params, 10) || 0;
        if (act === 'm') {
            // `ESC[>4m` and its like set the keyboard, not a style.
            if (/[<-?]/.test(params)) return;
            this._style = restyle(this._style, params);
            this._look = lookOf(this._style);
        } else if (act === 'K') {
            const [start, end] = n === 1 ? [0, this._at + 1] : [n === 2 ? 0 : this._at, this._chars.length];
            if (end >= this._chars.length) this._chars.length = this._looks.length = Math.min(start, this._chars.length);
            else for (let i = start; i < end; i++) { this._chars[i] = ' '; this._looks[i] = ''; }
        } else if (act === 'G' || act === 'C' || act === 'D') {
            const to = act === 'G' ? n - 1 : this._at + (act === 'C' ? n || 1 : -(n || 1));
            this._at = Math.min(Math.max(0, to), Math.max(FAR, this._chars.length));
        }
    }

    private _put(text: string): void {
        for (; this._chars.length < this._at;) { this._chars.push(' '); this._looks.push(''); }
        for (const char of text) {
            this._chars[this._at] = char;
            this._looks[this._at++] = this._look;
        }
    }

    /** The line being written, in its place. One with nothing in it yet is no line. */
    private _draw(end = false): void {
        if (this._open) this.lines.pop();
        this._open = end || this._chars.length > 0;
        if (!this._open) return;
        const line: Piece[] = [];
        let from = 0;
        for (let i = 1; i <= this._chars.length; i++) {
            const last = line.length === PIECES - 1;
            if (i < this._chars.length && (last || this._looks[i] === this._looks[from])) continue;
            line.push({ text: showHidden(this._chars.slice(from, i).join('')), look: last ? '' : this._looks[from]! });
            from = i;
        }
        this.lines.push(line);
        const extra = this.lines.length - this._kept;
        if (extra > 0) { this.lines.splice(0, extra); this.above += extra; }
    }

    private _end(): void {
        this._draw(true);
        this._open = false;
        this._chars = [];
        this._looks = [];
        this._at = 0;
    }
}

/**
 * What a command wrote, as a person reads it here: its lines written over once written over, no colour,
 * no other escape, and what nobody could see written out. It is what Copy takes, and what to give the
 * model in a tool's `content`: it then reads what the person does, and nothing a command hid from them.
 *
 * @example
 * return { toolCallId: call.id, content: plainOutput(output).slice(-8000), structuredContent: { output, exitCode } };
 */
export function plainOutput(output: string): string {
    const screen = new Screen(Infinity);
    screen.show(output, true);
    return screen.lines.map((line) => line.map((piece) => piece.text).join('')).join('\n');
}
