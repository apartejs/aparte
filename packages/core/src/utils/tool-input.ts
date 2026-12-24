import { showHidden } from './hidden-text.js';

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
export function describeToolInput(input: unknown, format?: (input: Record<string, unknown>) => string): string {
    const isObject = typeof input === 'object';
    if (input == null || (isObject && Object.keys(input).length === 0)) return '';
    // A host's own reading of its tool's arguments (`registerToolInputFormatter`), written for an
    // object. One that throws, or returns no text to read, falls back to what the model sent; `''` is
    // the host saying "show none".
    if (format && isObject && !Array.isArray(input)) {
        try {
            const text = format(input as Record<string, unknown>);
            if (text === '' || (typeof text === 'string' && text.trim())) return showHidden(text, true);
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
