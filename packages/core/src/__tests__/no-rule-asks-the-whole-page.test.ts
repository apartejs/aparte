/**
 * No rule of ours hangs a `:has()` on the page itself.
 *
 * `body:has(.x)` makes the browser look through the whole document again each time anything in it
 * changes, and in a chat something changes at every word that streams in: 3 to 4 ms of style per
 * chunk on a thread of a thousand messages. A state of the page is said by an attribute instead.
 */
import { describe, expect, it } from 'vitest';
import { readAparteStylesheet } from './read-stylesheet.js';

const PAGE_HAS = /(?:^|[\s,}(>+~])(?:html|body|:root)[^\s,{>+~]*:has\(/m;

describe('the stylesheets', () => {
    it('carry no :has() on html, body or :root', () => {
        const css = readAparteStylesheet().replace(/\/\*[\s\S]*?\*\//g, '');
        const found = css.split('\n').filter((line) => PAGE_HAS.test(line));
        expect(found).toEqual([]);
    });

    it('would be caught carrying one', () => {
        for (const rule of ['body:has(.x) {', 'html[lang]:has(.x) body {', '.a, :root:has(.x) {']) expect(rule).toMatch(PAGE_HAS);
        expect('.aparte-tbody:has(.x) {').not.toMatch(PAGE_HAS);
    });
});
