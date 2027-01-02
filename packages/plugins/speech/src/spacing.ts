/** Scripts written without spaces between words. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** Nothing goes between these and the word after them. */
const OPENING = /[\s([{«“‘'’"/@#-]/u;
/** Nothing goes between a word and these. */
const CLOSING = /[\s)\]}»”’'",.;:!?…%/-]/u;

const lastOf = (text: string): string => Array.from(text.slice(-2)).pop() ?? '';
const firstOf = (text: string): string => Array.from(text.slice(0, 2))[0] ?? '';

/** Whether a space is missing where `before` meets `after`. */
export function needsSpace(before: string, after: string): boolean {
    const left = lastOf(before);
    const right = firstOf(after);
    if (!left || !right) return false;
    if (OPENING.test(left) || CLOSING.test(right)) return false;
    return !UNSPACED.test(left) && !UNSPACED.test(right);
}

/** Two pieces of speech, with the space between them that no engine agrees on writing. */
export const join = (before: string, after: string): string =>
    `${before}${needsSpace(before, after) ? ' ' : ''}${after}`;
