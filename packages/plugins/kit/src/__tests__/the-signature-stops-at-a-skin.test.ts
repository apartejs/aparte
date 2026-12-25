/** `signature.css` draws nothing on a chat that wears a skin, and each of its rules says so itself. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

/** A rule of the parentheses also stops at a chat laid out in bubbles, where the words have one. */
const GUARD = /:not\(:where\(\[data-aparte-skin\], \[data-aparte-skin\] \*(?:, \[message-layout="bubbles"\] \*)?\)\)(?:::(?:before|after))?$/;
const css = readFileSync(fileURLToPath(new URL('../styles/signature.css', import.meta.url)), 'utf8').replace(/\/\*[^]*?\*\//g, '');
/** Every selector list of the sheet, the at-rules opened. */
const lists = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1]!.trim());
/** The blocks of values: they are given back where a skin begins, by `:where([data-aparte-skin])`. */
const isValues = (list: string): boolean => /^(:where\(:root\)|:where\(\[data-aparte-skin\]\)|html:not\()/.test(list);

it('ends every rule with the guard, which weighs nothing', () => {
    const rules = lists.filter((list) => !isValues(list));
    expect(rules.length, 'the sheet is read').toBeGreaterThan(15);
    for (const list of rules) {
        for (const one of list.split(/,\s*\n/).map((s) => s.trim())) expect(one, one).toMatch(GUARD);
    }
});

it('gives back where a skin begins every value it sets on the page and that is read outside its own rules', () => {
    const names = (at: string): string[] => [...(css.split(at)[1]!.split('}')[0]!).matchAll(/(--aparte-[\w-]+)\s*:/g)].map((m) => m[1]!);
    const given = names(':where(:root),\n:host {');
    const back = names(':where([data-aparte-skin]) {');
    // These two are read by its own rules alone, which stop at the skin already.
    expect(given.filter((name) => !back.includes(name))).toEqual(['--aparte-title-family', '--aparte-paren-width']);
});
