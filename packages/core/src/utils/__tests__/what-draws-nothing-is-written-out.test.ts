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

describe('showHidden', () => {
    it.each([
        ['a turned-around file name', 'invoice_\u202Efdp.exe', 'invoice_\\u202Efdp.exe'],
        ['an isolate', 'echo \u2067x\u2069', 'echo \\u2067x\\u2069'],
        ['a space nobody sees', 'office@bank.com\u200b.evil.test', 'office@bank.com\\u200B.evil.test'],
        ['a control character', 'a\u0007b\u009bc\u007f', 'a\\u0007b\\u009Bc\\u007F'],
        ['text hidden in tag characters', 'ok\u{E0072}\u{E006D}', 'ok\\uDB40\\uDC72\\uDB40\\uDC6D'],
        ['a carriage return alone', 'echo ok\rrm', 'echo ok\\u000Drm'],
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
        ['a right-to-left word and an accent on its own', 'שלום e\u0301'],
        ['spaces of other scripts', 'a\u00a0b\u3000c'],
    ])('leaves %s as they are', (_, text) => {
        expect(showHidden(text)).toBe(text);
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
