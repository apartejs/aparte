/**
 * The characters a person cannot see, in text a model wrote: refused in a reply it offers
 * (`suggestion-blocks.ts`), written out where a person decides about a tool call.
 */

/**
 * What draws nothing, or draws something other than what is there: controls, private-use and
 * unassigned code points, lone surrogates, a blank braille cell, and every default-ignorable code
 * point (zero-width and bidi controls, soft hyphen, fillers, variation selectors, the tag
 * characters a model reads as hidden text) except the joiners and the two emoji variation
 * selectors, whose place {@link joinerBelongs} checks.
 */
export const DRAWS_NOTHING = /[\p{Cc}\p{Co}\p{Cn}\p{Cs}\u2800]|(?!(?:\u200C|\u200D|\uFE0E|\uFE0F))\p{Default_Ignorable_Code_Point}/u;
/**
 * The three flags written as a tag sequence (England, Scotland, Wales): a black flag, tag
 * characters spelling a region, and a cancel tag. The tag characters are default-ignorable, so
 * they are read as the flag they draw, and only these three: any other run of tag characters is
 * hidden text.
 */
export const SUBDIVISION_FLAG = /\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F}/gu;
/** The joiners and the two emoji variation selectors. */
export const JOINERS = /\u200C|\u200D|\uFE0E|\uFE0F/gu;

const KEYCAP_BASE = /^[0-9#*]$/;
const EMOJI = /^\p{Emoji}$/u;
const PICTOGRAPH = /^\p{Extended_Pictographic}$/u;
const EMOJI_MODIFIER = /^\p{Emoji_Modifier}$/u;
const LETTER = /^[\p{L}\p{M}\p{N}]$/u;
/** The scripts that are written with a joiner or a non-joiner inside a word. */
const SHAPES_WITH_JOINERS = /^[\p{scx=Arab}\p{scx=Syrc}\p{scx=Thaa}\p{scx=Nkoo}\p{scx=Adlm}\p{scx=Rohg}\p{scx=Mong}\p{scx=Deva}\p{scx=Beng}\p{scx=Guru}\p{scx=Gujr}\p{scx=Orya}\p{scx=Taml}\p{scx=Telu}\p{scx=Knda}\p{scx=Mlym}\p{scx=Sinh}\p{scx=Mymr}\p{scx=Khmr}]$/u;
/** A virama: the sign that ends a consonant, after which a joiner may close the word (the Malayalam chillu). */
const VIRAMA = /^[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D\u0DCA\u1039\u17D2]$/;

/** The code point that ends at `at`, and the one that starts there; `''` past an end. */
const before = (text: string, at: number): string => Array.from(text.slice(Math.max(0, at - 2), at)).pop() ?? '';
const from = (text: string, at: number): string => Array.from(text.slice(at, at + 2))[0] ?? '';

/**
 * True when the joiner or variation selector at `at` sits where a reader sees what it does.
 * Anywhere else it draws nothing, and four invisible symbols between the letters of an ordinary
 * text carry a message the person never sees.
 *
 * - A variation selector follows an emoji (and after a digit, `#` or `*` only to make a keycap).
 * - A zero-width joiner sits inside an emoji sequence: a pictograph (or its skin tone, or the
 *   selector that follows one) before it and a pictograph after it.
 * - Either joiner otherwise sits between two letters of a script that is written with them
 *   (Arabic, Persian, the Indic scripts, Sinhala, Myanmar, Khmer…), or ends a word after a virama.
 *   In a Latin, Greek, Cyrillic or CJK text it draws nothing.
 *
 * What stays: in a script that uses a joiner, one is still invisible to a reader who does not read
 * that script.
 */
export function joinerBelongs(text: string, at: number): boolean {
    const c = text[at]!;
    const prev = before(text, at);
    const next = from(text, at + 1);
    if (c === '\uFE0E' || c === '\uFE0F') {
        return KEYCAP_BASE.test(prev) ? c === '\uFE0F' && next === '\u20E3' : EMOJI.test(prev);
    }
    if (c === '\u200D') {
        const base = prev === '\uFE0F' ? before(text, at - 1) : prev;
        if ((PICTOGRAPH.test(base) || EMOJI_MODIFIER.test(base)) && PICTOGRAPH.test(next)) return true;
    }
    return SHAPES_WITH_JOINERS.test(prev) && (SHAPES_WITH_JOINERS.test(next) || (VIRAMA.test(prev) && !LETTER.test(next)));
}

/** The letters and digits of the scripts written from right to left. */
const RIGHT_TO_LEFT = /^[\p{scx=Arab}\p{scx=Hebr}\p{scx=Syrc}\p{scx=Thaa}\p{scx=Nkoo}\p{scx=Adlm}\p{scx=Rohg}]$/u;
/** A name's own variant of an ideograph, a Mongolian letter's shape: a selector right after what it changes. */
const VARIANT = /^(?:\p{Ideographic}[\u{E0100}-\u{E01EF}]|\p{scx=Mong}[\u180B-\u180D\u180F])$/u;

/**
 * Whether a mark nobody sees gives an isolate its direction: `held` is what follows its opening, and the first
 * letter or mark in it decides. What another isolate holds does not count, as for the browser.
 */
function turnedByAMark(held: string): boolean {
    let inside = 0;
    for (const c of held) {
        if (/[\u2066-\u2068]/.test(c)) inside++;
        else if (c === '\u2069') { if (inside-- === 0) return false; }
        else if (inside === 0 && /[\p{L}\u200E\u200F\u061C]/u.test(c)) return c === '\u200F' || c === '\u061C';
    }
    return false;
}

/** Whether an invisible character stays as it is, `words` being the app's own and not the model's. */
function stays(text: string, at: number, found: string, words: boolean): boolean {
    if (found.search(JOINERS) === 0) return joinerBelongs(text, at);
    const prev = before(text, at);
    const next = from(text, at + found.length);
    // The three direction marks, which only move what is around them.
    if (/^[\u200E\u200F\u061C]$/.test(found)) return words || RIGHT_TO_LEFT.test(prev) || RIGHT_TO_LEFT.test(next);
    // An isolate that takes the direction of what it holds, and its end. Held by a mark, it would turn around.
    if (words && found === '\u2069') return !/^[\u200F\u061C]$/.test(next);
    if (words && found === '\u2068') return !turnedByAMark(text.slice(at + 1));
    return VARIANT.test(prev + found);
}

/**
 * In turn: what stays (a flag, a tab, the end of a line); a joiner; a line or paragraph separator and
 * the thinnest space, which nobody sees; an unusual space in a run of them, a hole that pushes what
 * follows out of sight; what draws nothing.
 */
const HIDDEN = new RegExp(`(${SUBDIVISION_FLAG.source}|\\r?\\n|\\t)|${JOINERS.source}|[\\u200A\\u2028\\u2029]|[^\\P{Zs} ](?=\\p{Zs}{2})|${DRAWS_NOTHING.source}`, 'gu');

/**
 * `text` with each of those characters spelled as JSON spells it (`\u202E`): a file name that turns
 * itself around reads as what it is, and a value that was JSON still is. What a reader sees the work
 * of stays: emoji, the joiners of the scripts written with them, a direction mark beside a
 * right-to-left letter.
 *
 * `words`: the app wrote this text around what the model sent (a label, a sentence, a formatted
 * amount). The direction marks stay in it, since every date and amount a browser formats in Arabic or
 * Hebrew holds some, and so do the isolates a translation library puts around a value.
 */
export function showHidden(text: string, words = false): string {
    return text.replace(HIDDEN, (found: string, kept: string | undefined, at: number) => kept ?? (stays(text, at, found, words) ? found
        : found.replace(/[^]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)));
}
