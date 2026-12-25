import { showHidden } from './hidden-text.js';
import type { AparteToolInputLine } from '../types/tools.js';

type Formatter = (input: Record<string, unknown>) => string | Record<string, unknown>;

/**
 * A tool call's arguments, as text — one implementation, two surfaces.
 *
 * The transcript row and the approval panel both show the arguments the model chose,
 * and they must show the SAME text: the row is the anchor that says a call is waiting,
 * the panel is where the person decides. Two renderings of one value drift, and here
 * the drift would be a person approving a call they read differently from the one that
 * runs. So it is a function in `utils/`, not a copy in each renderer.
 *
 * Pretty-printed JSON, because that is what the model actually sent and what every
 * reference implementation shows — a prose summary would be core inventing a reading
 * of arguments it knows nothing about.
 *
 * `''` means one thing: the call has no arguments. The panel reads it that way and shows no
 * block, so anything else, a value `JSON.stringify` gives up on or one that is not an object,
 * is written out: a person approves what the tool receives, never a question with its subject
 * missing.
 *
 * A character that draws nothing, or turns the text around it, is spelled out (`showHidden`).
 *
 * The return is TEXT and never markup: both call sites put it on screen through
 * `textContent` or an escaped interpolation, because the arguments are model-authored.
 */
export function describeToolInput(input: unknown, format?: Formatter): string {
    const isObject = typeof input === 'object';
    if (input == null || (isObject && Object.keys(input).length === 0)) return '';
    // A host's own reading of its tool's arguments (`registerToolInputFormatter`), written for an
    // object. One that throws, or returns no text to read, falls back to what the model sent; `''` is
    // the host saying "show none".
    if (format && isObject && !Array.isArray(input)) {
        try {
            const text = format(input as Record<string, unknown>);
            if (text === '' || (typeof text === 'string' && text.trim())) return showHidden(text, true);
            const lines = linesOf(text, true);
            if (lines) return lines.map(({ name, value }) => (name === undefined ? value : `${name}: ${value}`)).join('\n');
        } catch { /* the JSON below */ }
    }
    let json: string;
    try {
        json = JSON.stringify(input, null, 2);
    } catch {
        json = onOneLine(input);
    }
    return showHidden(json);
}

/**
 * The same arguments one by one, for the panel where a person decides: a command is code, everything
 * else is text they read, its name then its value. `null` when there is nothing to show this way: no
 * argument, one that is not an object, or a formatter that wrote the text itself. The panel then shows
 * {@link describeToolInput}'s.
 */
export function toolInputLines(input: unknown, format?: Formatter): AparteToolInputLine[] | null {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    if (format) {
        try {
            const read = format(input as Record<string, unknown>);
            if (read === '' || (typeof read === 'string' && read.trim())) return null;
            const lines = linesOf(read, true);
            if (lines) return lines;
        } catch { /* what the model sent, below */ }
    }
    return linesOf(input);
}

/** More line breaks in a row than a text or a file has. It starts on a break, so a long run of spaces is read once. */
const HOLE = /\n(?:[^\S\n]*\n){5,}/g;

/**
 * Each key of an object as a line; `null` when it has none. `words`: the app wrote it, and not the model.
 *
 * What the model wrote is not laid out for it: a hole in a value, which pushes what comes before or after
 * it out of sight, is written `\n`, and so is any line break in a name, which would read as two of them. An
 * empty text is written `""`.
 */
function linesOf(input: unknown, words = false): AparteToolInputLine[] | null {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const lines: AparteToolInputLine[] = [];
    const nameOf = (key: string): string => (words ? showHidden(key, true) : showHidden(key).replace(/\r?\n/g, '\\n') || '""');
    const textOf = (text: string): string => showHidden(text, words).replace(HOLE, (hole) => `\n${hole.slice(1, -1).replace(/\n/g, '\\n')}\n`) || (words ? '' : '""');
    for (const [key, value] of Object.entries(input)) {
        if (value === undefined) continue;
        const name = nameOf(key);
        // What will run reads as it is typed, and before the rest: where, how long, under what name.
        if (key === 'command' && typeof value === 'string') lines.unshift({ value: textOf(value), code: true });
        else if (value !== null && typeof value === 'object') lines.push({ name, value: showHidden(onOneLine(value)), code: true });
        else lines.push({ name, value: textOf(String(value)) });
    }
    return lines.length > 0 ? lines : null;
}

/**
 * The value as JSON on one line, however deep it goes. `JSON.stringify` calls itself for every
 * level, so a few thousand nested arrays are enough to make it throw, and `JSON.parse` reads
 * them without a word: this keeps a list of its own instead. A value that holds itself, which
 * only a hand-built segment can, says so where it does.
 */
function onOneLine(input: unknown): string {
    let out = '';
    /** The objects being written: what a value inside them may not be again. */
    const open = new Set<unknown>();
    /** What is left to write, last first. */
    const left: Array<() => void> = [];
    const write = (value: unknown): void => {
        if (typeof value === 'string') out += JSON.stringify(value);
        else if (value === null || typeof value !== 'object') out += String(value);
        else if (open.has(value)) out += '"[circular]"';
        else {
            const list = Array.isArray(value);
            open.add(value);
            out += list ? '[' : '{';
            left.push(() => { open.delete(value); out += list ? ']' : '}'; });
            Object.entries(value).reverse().forEach(([key, item], i, all) => left.push(() => {
                out += (i < all.length - 1 ? ',' : '') + (list ? '' : `${JSON.stringify(key)}:`);
                write(item);
            }));
        }
    };
    write(input);
    for (let next = left.pop(); next; next = left.pop()) next();
    return out;
}
