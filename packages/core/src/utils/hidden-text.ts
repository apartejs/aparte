/**
 * The characters a person cannot see, in text a model wrote: refused in a reply it offers
 * (`suggestion-blocks.ts`), written out where a person decides about a tool call.
 */

/**
 * What draws nothing, or draws something other than what is there: controls, private-use and
 * unassigned code points, lone surrogates, a blank braille cell, and every default-ignorable code
 * point (zero-width and bidi controls, soft hyphen, fillers, variation selectors, the tag
 * characters a model reads as hidden text) except the joiners and the two emoji variation
 * selectors, which emoji and many scripts are written with.
 */
export const DRAWS_NOTHING = /[\p{Cc}\p{Co}\p{Cn}\p{Cs}\u2800]|(?!(?:\u200C|\u200D|\uFE0E|\uFE0F))\p{Default_Ignorable_Code_Point}/u;
/**
 * The three flags written as a tag sequence (England, Scotland, Wales): a black flag, tag
 * characters spelling a region, and a cancel tag. The tag characters are default-ignorable, so
 * they are read as the flag they draw, and only these three: any other run of tag characters is
 * hidden text.
 */
export const SUBDIVISION_FLAG = /\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F}/gu;

/** A flag, a tab or the end of a line, which stay as they are; else a character to write out. */
const HIDDEN = new RegExp(`(${SUBDIVISION_FLAG.source}|\\r?\\n|\\t)|${DRAWS_NOTHING.source}`, 'gu');

/**
 * `text` with each of those characters spelled as JSON spells it (`\u202E`): a file name that turns
 * itself around reads as what it is, and a value that was JSON still is.
 */
export function showHidden(text: string): string {
    return text.replace(HIDDEN, (found: string, kept?: string) => kept ?? found.replace(/[^]/g, (unit) =>
        `\\u${unit.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`));
}
