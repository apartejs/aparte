import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonical, reference, samples, streamed } from './compare.js';

/**
 * This plugin formats a finished reply on its own, so it is held to what marked draws: every
 * sample of the corpus reads the same, but for the ones named here with the reason.
 */
const DIFFERS: Record<string, string> = {
    // Read another way on purpose.
    e02: 'bold closes against the colon or full stop inside it: what the author meant, above all in Chinese and Japanese',
    e03: 'bold closes against the colon or full stop inside it: what the author meant, above all in Chinese and Japanese',
    e04: 'bold closes against the colon or full stop inside it: what the author meant, above all in Chinese and Japanese',
    e08: 'bold closes against the colon or full stop inside it: what the author meant, above all in Chinese and Japanese',
    R08: 'bold closes against the colon or full stop inside it: what the author meant, above all in Chinese and Japanese',
    e07: '~x~ is text: "around ~5 min"',
    e06: '***a*** nests bold in italic the other way round, and looks the same',
    h03: 'a line underlined with === or --- is a paragraph, already written when the underline comes',
    a05: 'a reference link [x][1] is text: its address comes later',
    t04: 'a table starts with a |',
    t05: 'the line right after a table is not one of its rows',
    t06: 'a cell too many is kept',
    t08: 'rows without a delimiter line are a table',
    l08: '* then + is one list',
    x03: 'an HTML block is text, and what is inside it is Markdown',
    x05: 'an HTML block is text, and what is inside it is Markdown',
    H03: 'an address inside an HTML tag is no link',
    H11: 'an address inside an HTML tag is no link',
    H12: 'an address inside an HTML tag is no link',
    H15: 'an address inside an HTML tag is no link',
    u02: 'cut in the middle of a link',
    K05: 'cut in the middle of a link',
    u03: 'cut in the middle of a table',
    u04: 'cut in the middle of a picture',
    u06: 'cut on a list marker',
    u07: 'cut on a heading marker',
    // Still to be read as marked does.
    N01: 'a mark never closed',
    N02: 'a mark never closed',
    N03: 'a mark never closed',
    N04: 'a mark never closed',
    N05: 'a mark never closed',
    N07: 'a mark never closed',
    K03: 'a mark never closed',
    K06: 'a mark never closed',
    u01: 'a mark never closed',
    u05: 'a mark never closed',
    a08: 'brackets that are no link',
    c04: 'brackets that are no link',
    f01: 'brackets that are no link',
    v01: 'brackets that are no link',
    v02: 'brackets that are no link',
    z01: 'brackets that are no link',
    C02: 'brackets that are no link',
    R07: 'brackets that are no link',
    K07: 'brackets that are no link',
    K09: 'brackets that are no link',
    a01: 'where an address ends',
    a02: 'where an address ends',
    a03: 'where an address ends',
    a04: 'where an address ends',
    a06: 'where an address ends',
    a09: 'where an address ends',
    a10: 'where an address ends',
    a11: 'where an address ends',
    v03: 'where an address ends',
    v04: 'where an address ends',
    v08: 'where an address ends',
    H01: 'where an address ends',
    H02: 'where an address ends',
    H09: 'where an address ends',
    H10: 'where an address ends',
    H14: 'where an address ends',
    i02: 'a picture with a title, or in a link',
    i03: 'a picture with a title, or in a link',
    i04: 'a picture with a title, or in a link',
    H08: 'a picture with a title, or in a link',
    H13: 'a picture with a title, or in a link',
    l12: 'a block in a list item',
    l13: 'a block in a list item',
    k05: 'a block in a list item',
    v05: 'a block in a list item',
    v06: 'a block in a list item',
    l06: 'a block in a list item',
    R03: 'a block in a list item',
    N06: 'a paragraph after a nested list',
    N08: 'a paragraph after a nested list',
    R09: 'a paragraph after a nested list',
    q03: 'a paragraph after a nested list',
    k09: 'a code fence in a quote, or made of ~~~',
    k03: 'a code fence in a quote, or made of ~~~',
    t02: 'column alignment, and code or HTML in a cell',
    t03: 'column alignment, and code or HTML in a cell',
    R02: 'column alignment, and code or HTML in a cell',
    R06: 'column alignment, and code or HTML in a cell',
    H16: 'column alignment, and code or HTML in a cell',
    H18: 'column alignment, and code or HTML in a cell',
    h02: 'closing hashes, 1), a year that starts a line, [X], entities, a last backslash',
    l05: 'closing hashes, 1), a year that starts a line, [X], entities, a last backslash',
    l11: 'closing hashes, 1), a year that starts a line, [X], entities, a last backslash',
    c01: 'closing hashes, 1), a year that starts a line, [X], entities, a last backslash',
    n01: 'closing hashes, 1), a year that starts a line, [X], entities, a last backslash',
    K10: 'closing hashes, 1), a year that starts a line, [X], entities, a last backslash',
};

const SAMPLES = samples();

describe('@aparte/plugin-streaming-markdown — the replies marked draws', () => {
    it('reads the corpus whole', () => {
        expect(SAMPLES).toHaveLength(177);
        expect(new Set(SAMPLES.map((s) => s.id)).size).toBe(177);
        expect(Object.keys(DIFFERS).filter((id) => !SAMPLES.some((s) => s.id === id))).toEqual([]);
    });

    it.each(SAMPLES.map((s) => [s.id, s.md] as const))('draws %s as marked does', (id, md) => {
        const drawn = canonical(streamed(md));
        const expected = canonical(reference(md));
        // One that reads the same again leaves the list: it only gets shorter.
        if (id in DIFFERS) expect(drawn, `${id} reads as marked does now: take it off the list`).not.toBe(expected);
        else expect(drawn).toBe(expected);
    });

    it.each(SAMPLES.map((s) => [s.id, s.md] as const))('draws %s the same however it is cut', (_, md) => {
        const whole = canonical(streamed(md));
        for (const size of [1, 7, 40]) expect(canonical(streamed(md, size))).toBe(whole);
    });

    /*
     * The same comparison over real Markdown, kept out of the repo: APARTE_MD_SECTIONS names a
     * JSON array of strings. The count is printed, and each difference is written beside that file.
     */
    const sections = process.env.APARTE_MD_SECTIONS;
    it.runIf(sections)('counts the sections of a folder that differ', () => {
        const texts = JSON.parse(readFileSync(sections!, 'utf8')) as string[];
        const report: string[] = [];
        let unstable = 0;
        texts.forEach((md, i) => {
            const drawn = canonical(streamed(md));
            const expected = canonical(reference(md));
            if (canonical(streamed(md, 7)) !== drawn) unstable++;
            if (drawn === expected) return;
            let at = 0;
            while (drawn[at] === expected[at]) at++;
            const around = (s: string): string => s.slice(Math.max(0, at - 40), at + 40);
            report.push(`#${i}\n  marked ${around(expected)}\n  ours   ${around(drawn)}`);
        });
        writeFileSync(`${sections}.differ.txt`, report.join('\n'));
        console.warn(`${report.length} of ${texts.length} sections differ, ${unstable} change with the cut`);
        expect(unstable).toBe(0);
    }, 300_000);
});
