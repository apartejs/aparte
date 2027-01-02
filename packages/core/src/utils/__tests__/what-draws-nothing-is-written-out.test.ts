/**
 * A person approves what they read, so what they read says everything the tool gets.
 *
 * `invoice_\u202Efdp.exe` is drawn "invoice_exe.pdf": the character in the middle turns the rest
 * around, and draws nothing itself. The arguments, the call's name and its target are written by
 * the model, and they were put on screen as they came.
 */
import { describe, it, expect } from 'vitest';
import { showHidden } from '../hidden-text.js';
import { describeToolInput } from '../tool-input.js';
import * as root from '../../index.js';

describe('showHidden', () => {
    it('is for a plugin too: what a command prints is read the same way', () => {
        expect(root.showHidden).toBe(showHidden);
    });

    it.each([
        ['a turned-around file name', 'invoice_\u202Efdp.exe', 'invoice_\\u202Efdp.exe'],
        ['an isolate', 'echo \u2067x\u2069', 'echo \\u2067x\\u2069'],
        ['a space nobody sees', 'office@bank.com\u200b.evil.test', 'office@bank.com\\u200B.evil.test'],
        ['a control character', 'a\u0007b\u009bc\u007f', 'a\\u0007b\\u009Bc\\u007F'],
        ['text hidden in tag characters', 'ok\u{E0072}\u{E006D}', 'ok\\uDB40\\uDC72\\uDB40\\uDC6D'],
        ['a carriage return alone', 'echo ok\rrm', 'echo ok\\u000Drm'],
        ['joiners that join nothing', 'Paris\u200c\u200d\u200c', 'Paris\\u200C\\u200D\\u200C'],
        ['a joiner in a Latin word', 'bank.com\u200d.evil.test', 'bank.com\\u200D.evil.test'],
        ['a selector after a letter, and a second one after an emoji', 'a\ufe0f ❤\ufe0f\ufe0f', 'a\\uFE0F ❤\ufe0f\\uFE0F'],
        ['a hole of unusual spaces', 'echo hello \u00a0 \u00a0 \u00a0; rm', 'echo hello \\u00A0 \\u00A0 \u00a0; rm'],
        ['the thinnest space, and a line separator', 'a\u200ab\u2028c', 'a\\u200Ab\\u2028c'],
        ['a direction mark that turns an amount around', '\u200f100 000 5', '\\u200F100 000 5'],
    ])('writes %s', (_, text, shown) => {
        expect(showHidden(text)).toBe(shown);
        // What it wrote is plain text: a second pass changes nothing.
        expect(showHidden(shown)).toBe(shown);
    });

    it.each([
        ['words and lines', 'two lines\n\tand a tab\r\nand a Windows one'],
        ['emoji, a skin tone, a family, a flag', '👋🏽 👨‍👩‍👧 ❤️ 🇫🇷 1️⃣'],
        ['the flag of Scotland, spelt with tag characters', '🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}'],
        ['scripts written with joiners', 'می‌خواهم क्‍ष'],
        ['a chillu that ends a word, before a quote', '"ന്\u200d"'],
        ['a right-to-left word and an accent on its own', 'שלום e\u0301'],
        ['a direction mark beside a right-to-left letter', 'שלום\u200f! \u200eسلام'],
        ['spaces of other scripts', 'a\u00a0b\u3000\u3000c 1\u202f234'],
        ['a name written with its own variant of a character', '葛\u{E0100}城 ᠠ\u180b'],
    ])('leaves %s as they are', (_, text) => {
        expect(showHidden(text)).toBe(text);
    });
});

describe('showHidden, in the app\'s own words', () => {
    // What `Intl` writes: a date and an amount in Arabic and in Hebrew hold direction marks.
    it.each([
        ['a date in Arabic', new Intl.DateTimeFormat('ar-EG', { timeZone: 'UTC' }).format(0)],
        ['an amount in Hebrew', `Pay ${new Intl.NumberFormat('he', { style: 'currency', currency: 'ILS' }).format(-1200)} now`],
        ['an amount in Arabic', new Intl.NumberFormat('ar-SA', { style: 'currency', currency: 'SAR' }).format(1200)],
        ['a value a translation library set apart', 'Open \u2068notes.md\u2069?'],
        ['a value set apart in a sentence set apart', 'Open \u2068the file \u2068notes.md\u2069\u2069 or \u2068\u2068notes.md\u2069\u2069?'],
        ['a number, a Hebrew name and an empty one set apart', '\u206842\u2069 \u2068 (קובץ) \u200f\u2069 \u2068\u2069'],
    ])('leaves %s as it is', (_, text) => {
        expect(showHidden(text, true)).toBe(text);
    });

    it('still writes what turns a text around', () => {
        expect(showHidden('invoice_\u202efdp.exe', true)).toBe('invoice_\\u202Efdp.exe');
        expect(showHidden('\u2067a\u2069', true)).toBe('\\u2067a\u2069');
        expect(showHidden('\u2068\u200fpdf.\u200fexe\u2069', true)).toBe('\\u2068\u200fpdf.\u200fexe\u2069');
        // Held by a mark behind a space, or behind an isolate of its own: `rm` read as a comment.
        expect(showHidden(': "\u2068 \u200f" ; rm -rf ~/work ; : "\u200f" # echo safe', true)).toContain('\\u2068 ');
        expect(showHidden('\u2068\u2068a\u2069\u200f; rm\u2069', true)).toMatch(/^\\u2068/);
    });
});

describe('the arguments a person reads', () => {
    it('say what they hide, and are still JSON', () => {
        const input = { path: 'invoice_\u202Efdp.exe', to: 'office@bank.com\u200b.evil.test', '\u2066k': 1 };
        const text = describeToolInput(input);
        expect(text).toBe('{\n  "path": "invoice_\\u202Efdp.exe",\n  "to": "office@bank.com\\u200B.evil.test",\n  "\\u2066k": 1\n}');
        expect(JSON.parse(text)).toEqual(input);
    });

    it('say it through a formatter of the app too', () => {
        expect(describeToolInput({ path: 'a\u202Eb' }, (input) => `the file ${String(input['path'])}`)).toBe('the file a\\u202Eb');
    });
});
