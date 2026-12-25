/**
 * What the passes over HTML with no DOM (a server render, a Worker) share: the sanitizer's scrub, the
 * image policy and the link target read the same text, so they must agree with a browser, and with each
 * other, on where a comment ends and what an attribute is. Not from the package barrel.
 */
import { escapeAttr } from '../utils/escape.js';

/** The attributes of a tag, by name in small letters, as `readTag` reads them. */
export type TagAttrs = Array<[string, string]>;

export const ASCII_LETTER = /[A-Za-z]/;
/** An attribute that can be written back as it is. */
export const SAFE_ATTR_NAME = /^[a-z][a-z0-9_.:-]*$/;
/** Elements whose text a browser does not read as markup: a pass copies them through. */
export const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext']);

const COMMENT_END = /--!?>/g;

/**
 * Past the end of the comment whose `<!--` ends at `at`, as a browser reads it: `-->` or `--!>`, at once for
 * `<!-->` and `<!--->`. An unclosed one runs to the end.
 */
export function commentEnd(html: string, at: number): number {
    if (html[at] === '>') return at + 1;
    if (html.startsWith('->', at)) return at + 2;
    COMMENT_END.lastIndex = at;
    const m = COMMENT_END.exec(html);
    return m ? m.index + m[0].length : html.length;
}

export const attrOf = (attrs: TagAttrs, name: string): string | undefined => attrs.find(([key]) => key === name)?.[1];

/** A start tag written from its attributes; one whose name is not safe is left out. */
export const startTag = (tag: string, attrs: TagAttrs): string =>
    `<${tag}${attrs.filter(([name]) => SAFE_ATTR_NAME.test(name)).map(([name, value]) => ` ${name}="${escapeAttr(value)}"`).join('')}>`;
