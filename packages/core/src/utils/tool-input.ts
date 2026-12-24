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
    return showHidden(written(input, format));
}

function written(input: unknown, format?: (input: Record<string, unknown>) => string): string {
    const isObject = typeof input === 'object';
    if (input == null || (isObject && Object.keys(input).length === 0)) return '';
    // A host's own reading of its tool's arguments (`registerToolInputFormatter`); one that
    // throws, or returns something other than text, falls back to what the model sent.
    if (format && isObject) {
        try {
            const text = format(input as Record<string, unknown>);
            if (typeof text === 'string') return text;
        } catch { /* the JSON below */ }
    }
    try {
        return JSON.stringify(input, null, 2);
    } catch {
        return onOneLine(input);
    }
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
    /** What is left to write, last first: text as it is, a value, or the end of an object. */
    const left: Array<string | { value: unknown } | { end: unknown }> = [{ value: input }];
    for (let next = left.pop(); next !== undefined; next = left.pop()) {
        if (typeof next === 'string') { out += next; continue; }
        if ('end' in next) { open.delete(next.end); continue; }
        const { value } = next;
        if (value === null || typeof value !== 'object') { out += typeof value === 'string' ? JSON.stringify(value) : String(value); continue; }
        if (open.has(value)) { out += '"[circular]"'; continue; }
        open.add(value);
        const list = Array.isArray(value);
        const entries = Object.entries(value);
        out += list ? '[' : '{';
        left.push({ end: value }, list ? ']' : '}');
        for (let i = entries.length - 1; i >= 0; i--) {
            const [key, item] = entries[i]!;
            left.push({ value: item }, (i ? ',' : '') + (list ? '' : `${JSON.stringify(key)}:`));
        }
    }
    return out;
}
