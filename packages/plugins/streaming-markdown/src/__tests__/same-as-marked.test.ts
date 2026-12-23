import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonical, reference, samples, streamed } from './compare.js';

/**
 * This plugin formats a finished reply on its own, so it is held to what marked draws: every
 * sample of the corpus reads the same, but for the ones named here with the reason.
 */
const DIFFERS: Record<string, string> = {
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
    u03: 'cut in the middle of a table',
    u06: 'cut on a list marker',
    u07: 'cut on a heading marker',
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
