/**
 * Fenced code blocks, one line at a time: where a fence opens, what a line of the block holds,
 * and which line ends it.
 *
 * CommonMark's rules, as far as a stream can apply them. A fence is three backticks or tildes,
 * or more, and the closing one is at least as long. What stands before the opening fence on its
 * line — the indentation of a list, a quote's `>` — stands before every line of the block, so it
 * is no part of the code. The departures are a model's habits: a block may open after words
 * (`Like this: ```js`), and only its closing fence ends it — one line of code that forgot its
 * indentation would, by the rule, end the list item and the block with it.
 *
 * The text is a model's, and a line of it is read again at each piece that comes: every pattern is
 * linear in the line it reads, and what a line can hold back is bounded (`FURTHEST`).
 */

/** The most a line has before a fence, in characters. Further along, what comes is text. */
const FURTHEST = 200;

/** What a line has before its own words: indentation, quote marks, list markers. */
const LEAD = String.raw`(?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t])))*[ \t]*`;
const LINE_LEAD = new RegExp(`^${LEAD}`);

/**
 * Where a fence may open: at the start of its line, with the indentation and the quote marks
 * before it, which go with it; after a list marker, which stays in the text; or, of backticks,
 * after words. Tildes need a language: a row of them alone is what a compiler underlines with.
 */
const TILDES = String.raw`~{3,}[ \t]*(?=[\w{])`;
const OPENING = new RegExp(`^[ \\t>]{0,${FURTHEST}}(?:\`{3}|${TILDES})|\`{3}|^(${LEAD})${TILDES}`, 'm');

/** An opening fence's line: what goes with the fence, the fence, its info string. */
const OPENING_LINE = /^([ \t>]*)(`{3,}|~{3,})(.*)$/s;

/** A closing fence, the language glued to it when it is an opening one, and the blanks after. */
const CLOSING = /^[ \t]*(`{3,}|~{3,})((?:[\w{][^\s`]*)?)[ \t\r]*/;

/** An info string that is a language and nothing more. */
const LANGUAGE = /^[\w{]\S*$/;

/** An open block: the fence that ends it, and what its lines start with. */
export interface Fence {
    /** The opening fence, `` ``` `` or longer: the closing one repeats it, at least. */
    run: string;
    /** The quote marks before it. */
    quotes: number;
    /** The indentation after them, in columns, a list marker counting for the room it takes. */
    indent: number;
    /** The indentation before them: that of the list item the block is in. */
    outer: number;
    /** How far along a line its closing fence can start, in columns. */
    reach: number;
}

/** The columns `text` takes: a tab goes on to the next multiple of four. */
function columns(text: string): number {
    let n = 0;
    for (const c of text) n += c === '\t' ? 4 - (n % 4) : 1;
    return n;
}

/** The columns `line` is indented by. */
export function indentOf(line: string): number {
    return columns(/^[ \t]*/.exec(line)![0]);
}

/** `line` without its first `max` columns of indentation, or without all it has. A tab goes whole. */
export function outdent(line: string, max: number): string {
    let at = 0;
    for (let n = 0; n < max && (line[at] === ' ' || line[at] === '\t'); at++) n += line[at] === '\t' ? 4 - (n % 4) : 1;
    return line.slice(at);
}

/**
 * What a line of text still being written says of a fence that would come next on it: what it has
 * before its words, and an `x` for the words, however long. A list marker that is not whole yet
 * (`12`) stays as it is.
 */
export function lineSoFar(line: string): string {
    if (line.length > FURTHEST) return 'x';
    const lead = LINE_LEAD.exec(line)![0];
    return /^(?:[-*+]|\d{1,9}[.)]?)?$/.test(line.slice(lead.length)) ? line : lead + 'x';
}

/** Whether `line`, still being written, may be a tilde fence on its way: its language has not come. */
export function isFenceComing(line: string): boolean {
    return line.length <= FURTHEST && /^~+[ \t]*$/.test(line.slice(LINE_LEAD.exec(line)![0].length));
}

/** Whether `line`, still being written, holds only what goes with a fence: indentation, quote marks. */
export function isBeforeFence(line: string): boolean {
    return line.length <= FURTHEST && /^[ \t>]+$/.test(line);
}

/** Where a fence opens in `text`, or -1. `line` is what its first line holds already (`lineSoFar`). */
export function indexOfFence(text: string, line: string): number {
    const hit = OPENING.exec(line + text);
    return hit ? Math.max(0, hit.index + (hit[1]?.length ?? 0) - line.length) : -1;
}

/**
 * The opening fence `text` starts with, once its line is whole: `null` until then. `inline` is
 * where it ends when it opens nothing. Three backticks closed on their line are inline code; after
 * words (`line` has some) a sentence that goes on only mentions them; and so with tildes, unless
 * a language follows.
 */
export function readOpening(text: string, line: string): { lead: string; run: string; info: string; length: number; inline?: number } | null {
    const end = text.indexOf('\n');
    if (end === -1) return null;
    const [whole, lead, run, rest] = OPENING_LINE.exec(text.slice(0, end)) as unknown as [string, string, string, string];
    const info = rest.trim();
    const opens = run[0] === '~' ? /^\w|^\{/.test(rest) || LANGUAGE.test(info)
        : line.endsWith('x') ? !info || (LANGUAGE.test(info) && !info.includes('`'))
        : !info.includes('`');
    return { lead, run, info, length: end + 1, ...(opens ? {} : { inline: whole.lastIndexOf(run[0]!) + 1 }) };
}

/** The block `run` opens, after `before` on its line. */
export function openFence(before: string, run: string): Fence {
    const lead = LINE_LEAD.exec(before)![0];
    const quotes = lead.split('>').length - 1;
    const quoted = lead.lastIndexOf('>') + 1;
    // The space after a quote mark is the mark's own.
    const indent = columns(lead.slice(quoted && /[ \t]/.test(lead[quoted] ?? '') ? quoted + 1 : quoted));
    return {
        run,
        quotes,
        indent,
        outer: quoted ? columns(lead.slice(0, lead.indexOf('>'))) : indent,
        // A quote mark, or a fence, may stand up to three spaces past its place.
        reach: columns(lead) + 3 * (quotes + 1),
    };
}

/**
 * Read one line of an open block: the `code` it holds or, when it is the closing fence, where on
 * the line the text `after` the block starts. `null` while the line is not `whole` and what has
 * come of it does not tell.
 *
 * A fence with a language glued to it (`` ```js ``) opens a block, so inside this one it is code
 * (`opens`: the next bare fence, its own, will end this block); words after the closing fence are
 * text, as models write them.
 */
export function readBlockLine(line: string, fence: Fence, whole: boolean): { code: string; opens?: boolean } | { after: number } | null {
    // Still what stands before the code, or before a closing fence.
    if (!whole && /^[ \t>]*$/.test(line) && columns(line) <= fence.reach) return null;
    let text = line;
    for (let i = 0; i < fence.quotes && indentOf(text) <= (i ? 0 : fence.outer) + 3; i++) text = text.replace(/^[ \t]*> ?/, '');
    const code = outdent(text, fence.indent);

    if (indentOf(text) > fence.indent + 3) return { code };
    const hit = CLOSING.exec(text);
    if (!hit) return !whole && /^[ \t]*(?:`+|~+)$/.test(text) ? null : { code };
    const [read, run, language] = hit as unknown as [string, string, string];
    const alone = read.length === text.length;
    if (alone && !whole) return null;
    if (run[0] !== fence.run[0] || run.length < fence.run.length) return { code };
    if (alone && language) return { code, opens: true };
    return { after: alone ? line.length : line.length - text.length + text.indexOf(run) + run.length };
}

/**
 * How much of `text`, the end of what has come of a line of code, can be shown: all of it but a
 * fence it ends on, which the reply may end on too — `const a = 1;` and the closing backticks,
 * with no newline between.
 */
export function endOfCode(text: string, fence: Fence): number {
    let end = text.length;
    while (end > 0 && (text[end - 1] === ' ' || text[end - 1] === '\t')) end--;
    let at = end;
    while (at > 0 && text[at - 1] === fence.run[0]) at--;
    return at === end ? text.length : at;
}

/** Whether `text`, the end of a reply, is a fence of backticks and nothing else. */
export function isFenceAlone(text: string): boolean {
    return /^[ \t>]*`{3,}\s*$/.test(text);
}

/** The backtick fence to write `code` in: longer than any of its own that would end the block. */
export function fenceFor(code: string): string {
    let run = 3;
    for (const [, own] of code.matchAll(/^ {0,3}(`{3,})/gm)) run = Math.max(run, own!.length + 1);
    return '`'.repeat(run);
}
