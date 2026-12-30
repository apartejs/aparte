/** What a command writes, drawn line by line in a box: only the lines that changed are drawn again. */
import { Screen, type Piece } from './screen.js';

/** A stretch of a line that leads somewhere. */
export interface Link { from: number; to: number; url: string }

function written(text: string, look: string): string | HTMLElement {
    if (!look) return text;
    const span = document.createElement('span');
    span.className = look;
    span.textContent = text;
    return span;
}

/** `linksIn` reads the whole line: a command may write an address in several looks, its port in bold. */
function rowOf(line: readonly Piece[], linksIn?: (line: string) => Link[]): HTMLElement {
    const row = document.createElement('div');
    const links = linksIn?.(line.map((piece) => piece.text).join('')) ?? [];
    let before = 0;
    let anchor: HTMLAnchorElement | null = null;
    // One at a time: a line can hold more pieces than a call takes arguments.
    for (const { text, look } of line) {
        for (let from = 0; from < text.length;) {
            const link = links[0];
            if (link && before + from >= link.to) {
                links.shift();
                anchor = null;
                continue;
            }
            const inside = link !== undefined && before + from >= link.from;
            const to = Math.min(text.length, link ? (inside ? link.to : link.from) - before : Infinity);
            if (inside && !anchor) {
                anchor = document.createElement('a');
                anchor.href = link.url;
                anchor.target = '_blank';
                anchor.rel = 'noopener noreferrer';
                row.append(anchor);
            }
            (inside ? anchor! : row).append(written(text.slice(from, to), look));
            from = to;
        }
        before += text.length;
    }
    return row;
}

export class Output {
    private readonly _screen = new Screen();
    /** The lines drawn, and how many came before the first of them. */
    private _rows: HTMLElement[] = [];
    private _gone = 0;

    /** `_linksIn`: the addresses of a line, for a box whose addresses are links. */
    constructor(private readonly _box: HTMLElement, private readonly _linksIn?: (line: string) => Link[]) {}

    get empty(): boolean { return this._rows.length === 0; }
    /** How many lines came before the first one kept. */
    get above(): number { return this._screen.above; }

    /** `text`: all it has written so far. */
    show(text: string, over: boolean): void {
        const from = this._screen.show(text, over);
        const { above, lines } = this._screen;
        // The rows that stay: those the screen has not let go of, and that come before what it changed.
        const start = Math.max(0, above - this._gone), end = Math.max(start, from - this._gone);
        this._rows.forEach((row, i) => { if (i < start || i >= end) row.remove(); });
        const stay = this._rows.slice(start, end);
        const fresh = lines.slice(stay.length).map((line) => rowOf(line, this._linksIn));
        this._box.append(...fresh);
        this._rows = stay.concat(fresh);
        this._gone = above;
    }
}
