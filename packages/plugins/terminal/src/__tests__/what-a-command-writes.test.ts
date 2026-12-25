/**
 * What a command writes, read into lines: the colours it asks for as names of ours, a line it
 * writes over, an escape the pipe cut in two. Nothing it sends is lost out of sight, and nothing
 * it sends is anything but text and a class.
 */
import { describe, it, expect } from 'vitest';
import { plainOutput, Screen } from '../screen.js';

const ESC = '\x1b';
/** The lines of a command that has ended, as text. */
const read = (text: string): string[] => said(shown(text));
const said = (screen: Screen): string[] => screen.lines.map((line) => line.map((piece) => piece.text).join(''));
const shown = (text: string): Screen => {
    const screen = new Screen();
    screen.show(text, true);
    return screen;
};
/** The pieces of its one line, as `look:text`. */
const looks = (text: string): string[] => shown(text).lines[0]!.map((piece) => `${piece.look}:${piece.text}`);

describe('its lines', () => {
    it('are cut at each end of line, the empty ones kept and the last one not counted twice', () => {
        expect(read('one\n\ntwo\r\nthree\n')).toEqual(['one', '', 'two', 'three']);
        expect(read('no end')).toEqual(['no end']);
        expect(read('')).toEqual([]);
    });

    it('are written over by a carriage return, one character after another', () => {
        expect(read('Building 10%\rBuilding 99%\nok')).toEqual(['Building 99%', 'ok']);
        // As a terminal does: what the new text does not reach stays, unless the line was erased.
        expect(read('Installing...\r/')).toEqual(['/nstalling...']);
        expect(read(`Installing...\r${ESC}[K/`)).toEqual(['/']);
        expect(read(`Installing...${ESC}[2K\rDone`)).toEqual(['Done']);
        expect(read(`12345${ESC}[3Gx${ESC}[1D${ESC}[1Dy`)).toEqual(['1yx45']);
        expect(read('abc\b\bX')).toEqual(['aXc']);
    });

    it('keep what a line holds when its end comes in the next piece', () => {
        const screen = new Screen();
        screen.show('done 100%\r', false);
        screen.show('done 100%\r\nnext', false);
        expect(said(screen)).toEqual(['done 100%', 'next']);
    });

    it('are the last five thousand, and it says how many came before', () => {
        const text = Array.from({ length: 5210 }, (_, i) => `line ${i + 1}`).join('\n');
        const screen = shown(text);
        expect(screen.lines).toHaveLength(5000);
        expect(screen.above).toBe(210);
        expect(said(screen)[0]).toBe('line 211');
        // The whole of it is still there to copy.
        expect(plainOutput(text).split('\n')).toHaveLength(5210);
    });
});

describe('its colours', () => {
    it('are the names of ours, the bright ones with them', () => {
        expect(looks(`${ESC}[32m✓${ESC}[39m passed ${ESC}[91;1mfail${ESC}[0m end`)).toEqual([
            'aparte-terminal-green:✓', ': passed ', 'aparte-terminal-red aparte-terminal-bold:fail', ': end',
        ]);
    });

    it('are the nearest of ours when it asks for one of 256, or of 16 million', () => {
        const asks: [string, string][] = [
            ['38;5;2', 'green'], ['38;5;9', 'red'], ['38;5;196', 'red'], ['38;5;33', 'blue'], ['38;5;240', 'black'], ['38;5;255', 'white'],
            ['38;2;255;165;0', 'yellow'], ['38;2;80;250;123', 'green'], ['38;2;255;121;198', 'magenta'], ['38;2;0;200;200', 'cyan'],
            ['38:2::255:0:0', 'red'], ['38:5:33', 'blue'],
        ];
        for (const [code, name] of asks) expect(looks(`${ESC}[${code}mx`), code).toEqual([`aparte-terminal-${name}:x`]);
    });

    it('on a ground of its own, a text is the ink: it can always be read', () => {
        expect(looks(`${ESC}[31;41mhidden?`)).toEqual(['aparte-terminal-on-red:hidden?']);
        expect(looks(`${ESC}[30;42m PASS ${ESC}[49m`)).toEqual(['aparte-terminal-on-green: PASS ']);
        expect(looks(`${ESC}[7mpicked${ESC}[27m no`)).toEqual(['aparte-terminal-on-ink:picked', ': no']);
        expect(looks(`${ESC}[36;7mpicked`)).toEqual(['aparte-terminal-on-cyan:picked']);
    });

    it('go with their styles, and a style it does not know is no style', () => {
        expect(looks(`${ESC}[2;3;4;9mall${ESC}[22;23;24;29mnone${ESC}[4:3mcurl${ESC}[4:0m${ESC}[73mx`)).toEqual([
            'aparte-terminal-dim aparte-terminal-italic aparte-terminal-underline aparte-terminal-strike:all', ':none',
            'aparte-terminal-underline:curl', ':x',
        ]);
        // Concealed: a terminal hides it. Not here.
        expect(looks(`${ESC}[8mrm -rf /`)).toEqual([':rm -rf /']);
    });

    it('last from a line to the next', () => {
        const screen = shown(`${ESC}[31mone\ntwo`);
        expect(screen.lines.map((line) => line[0]!.look)).toEqual(['aparte-terminal-red', 'aparte-terminal-red']);
    });
});

describe('what else it sends', () => {
    it('is dropped when it has nothing to show: a title, a link, a move, a mode, a bell', () => {
        expect(read(`${ESC}]0;my title\x07${ESC}]8;;https://evil.example${ESC}\\the docs${ESC}]8;;${ESC}\\ ${ESC}[2J${ESC}[H${ESC}[1A${ESC}[?25l${ESC}(B${ESC}=${ESC}7ok\x07`))
            .toEqual(['the docs ok']);
        expect(read(`${ESC}P1$r0m${ESC}\\${ESC}_payload${ESC}\\ok`)).toEqual(['ok']);
    });

    it('is written out when nobody could see it, or when it turns the text around', () => {
        expect(read('invoice_\u202Efdp.exe')).toEqual(['invoice_\\u202Efdp.exe']);
        expect(read('a\u200Bb\x00')).toEqual(['a\\u200Bb\\u0000']);
        expect(read('naïve 👩‍💻 日本語 עברית\ttab')).toEqual(['naïve 👩‍💻 日本語 עברית\ttab']);
    });

    it('is text, whatever it looks like', () => {
        expect(looks('<img src=x onerror=alert(1)>')).toEqual([':<img src=x onerror=alert(1)>']);
        expect(looks(`${ESC}[31\x01"onclick="x`)).toEqual([':\\u001B[31\\u0001"onclick="x']);
    });

    it('waits for its end when the pipe cut an escape in two, and never past the end of the command', () => {
        const screen = new Screen();
        screen.show(`ok ${ESC}[3`, false);
        expect(said(screen)).toEqual(['ok ']);
        screen.show(`ok ${ESC}[32mgreen`, false);
        expect(screen.lines[0]!.map((p) => p.look)).toEqual(['', 'aparte-terminal-green']);
        // Nothing hides behind an escape that never ends.
        expect(read(`start ${ESC}]0;the rest of the output`)).toEqual(['start \\u001B]0;the rest of the output']);
        expect(read(`start ${ESC}]0;title\nnext`)).toEqual(['start \\u001B]0;title', 'next']);
        const long = new Screen();
        long.show(`${ESC}]0;${'x'.repeat(5000)}`, false);
        expect(said(long)[0]).toContain('xxxx');
    });

    it('is shown when it is more than a title or a link: nothing long, nor of several lines, goes unseen', () => {
        for (const kind of ['_', 'P', 'X', '^']) {
            expect(read(`a${ESC}${kind}IGNORE\nTHE PERSON${ESC}\\b`), kind).toEqual([`a\\u001B${kind}IGNORE`, 'THE PERSONb']);
        }
        expect(read(`${ESC}]0;${'x'.repeat(3000)}\x07`)[0]).toContain('xxxx');
        // Live as read back: the same lines.
        const live = new Screen();
        const text = `${ESC}_one\ntwo\nthree`;
        for (let i = 1; i <= text.length; i++) live.show(text.slice(0, i), false);
        live.show(`${text}${ESC}\\`, true);
        expect(said(live)).toEqual(read(`${text}${ESC}\\`));
    });

    it('cannot ask for a line as long as it likes', () => {
        expect(read(`${ESC}[999999999Gx`)[0]!.length).toBeLessThan(2000);
        expect(read(`${ESC}[999999999Cx`)[0]!.length).toBeLessThan(2000);
    });
});

describe('a text that grows', () => {
    it('is written from where it stood: only what is new is read', () => {
        const screen = new Screen();
        expect(screen.show('one\ntw', false)).toBe(0);
        const first = screen.lines[0];
        expect(screen.show('one\ntwo\nthree', false)).toBe(1);
        expect(screen.lines[0]).toBe(first);
        expect(said(screen)).toEqual(['one', 'two', 'three']);
    });

    it('goes on when its beginning was let go of, and keeps the lines it had', () => {
        const all = Array.from({ length: 400 }, (_, i) => `step ${i}`).join('\n');
        const screen = new Screen();
        screen.show(all.slice(0, 2000), false);
        screen.show(all.slice(600), false);
        expect(said(screen)).toEqual(all.split('\n'));
    });

    it('goes on when what it writes repeats itself', () => {
        // The same long warning under each file: the place it goes on from is not the first that looks like it.
        const warning = `  warning: ${'unused variable in this translation unit '.repeat(7)}`;
        const all = Array.from({ length: 900 }, (_, i) => `src/file${i}.c: In function main:\n${warning}`).join('\n');
        const screen = new Screen();
        let first: unknown;
        for (let end = 60_000; end <= all.length; end += 9_000) {
            screen.show(all.slice(Math.max(0, end - 100_000), end), false);
            first ??= screen.lines[0];
        }
        expect(screen.lines[0]).toBe(first);
        expect(said(screen).join('\n')).toBe(all.slice(0, 60_000 + 9_000 * Math.floor((all.length - 60_000) / 9_000)));
    });

    it('keeps what was written when it wrote faster than it was read', () => {
        const burst = (from: number): string => Array.from({ length: 3000 }, (_, i) => `line ${from + i} ${'.'.repeat(30)}`).join('\n').slice(-100_000);
        const screen = new Screen();
        screen.show(burst(0), false);
        const before = screen.above + screen.lines.length;
        screen.show(burst(50_000), false);
        expect(screen.above + screen.lines.length).toBeGreaterThan(before + 2000);
        expect(said(screen).some((line) => line.startsWith('line 2999 '))).toBe(true);
        expect(said(screen).at(-1)).toMatch(/^line 52999 /);
    });

    it('keeps its lines when the result is the same text, its last blank lines cut', () => {
        const screen = new Screen();
        screen.show('one\ntwo\n\n', false);
        const [first] = screen.lines;
        expect(screen.show('one\ntwo', true)).toBe(3);
        expect(screen.lines[0]).toBe(first);
        expect(said(screen)).toEqual(['one', 'two', '']);
    });

    it('starts over when it is another text', () => {
        const screen = new Screen();
        screen.show(`${ESC}[31mrunning`, false);
        expect(screen.show('done', true)).toBe(0);
        expect(screen.lines).toEqual([[{ text: 'done', look: '' }]]);
    });
});

it('copies as plain text, without an escape in it', () => {
    expect(plainOutput(`${ESC}[32m✓${ESC}[0m ok\r\nwas 1%\rnow 2%\n`)).toBe('✓ ok\nnow 2%');
});
