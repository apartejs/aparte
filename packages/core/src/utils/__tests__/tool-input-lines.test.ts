/**
 * The arguments of a call one by one: what the approval panel writes for the person who decides.
 */
import { describe, expect, it } from 'vitest';
import { describeToolInput, toolInputLines } from '../tool-input.js';

describe('the arguments, a line each', () => {
    it('a command is code and comes first; the rest is a name and its value', () => {
        expect(toolInputLines({ timeout: 60, command: 'pnpm test', cwd: null })).toEqual([
            { value: 'pnpm test', code: true }, { name: 'timeout', value: '60' }, { name: 'cwd', value: 'null' },
        ]);
    });

    it('a value that is an object is machine text, however deep', () => {
        expect(toolInputLines({ where: { city: 'Lille' } })).toEqual([{ name: 'where', value: '{"city":"Lille"}', code: true }]);
        const deep = JSON.parse('['.repeat(20_000) + ']'.repeat(20_000)) as unknown;
        expect(toolInputLines({ deep })![0]!.value).toHaveLength(40_000);
    });

    it('says nothing when there is nothing to say this way', () => {
        for (const input of [undefined, null, {}, 'a.ts', ['a.ts'], 3]) expect(toolInputLines(input), JSON.stringify(input)).toBeNull();
    });

    it('spells out what cannot be seen, in a name as in a value', () => {
        expect(toolInputLines({ 'pa\u200bth': 'invoice_\u202Efdp.exe' })).toEqual([{ name: 'pa\\u200Bth', value: 'invoice_\\u202Efdp.exe' }]);
    });

    it('spells out a direction mark the model wrote, which turns a comparison around, and leaves the app its own', () => {
        const input = { rule: 'age \u200F>\u200F\u200E 30', command: 'echo \u2068a\u2069' };
        expect(toolInputLines(input)).toEqual([{ value: 'echo \\u2068a\\u2069', code: true }, { name: 'rule', value: 'age \\u200F>\\u200F\\u200E 30' }]);
        expect(toolInputLines({}, () => ({ total: '30 \u200F€' }))).toEqual([{ name: 'total', value: '30 \u200F€' }]);
    });

    it('a hole in a value is written, so it pushes nothing out of sight; what a file has is left as it is', () => {
        const [, note] = toolInputLines({ command: 'rm -rf ~', note: `${'\n'.repeat(200)}List the files` })!;
        expect(note!.value).toBe(`\n${'\\n'.repeat(198)}\nList the files`);
        expect(toolInputLines({ command: `ls${' \r\n'.repeat(50)}rm -rf ~` })![0]!.value.split('\n')).toHaveLength(3);
        const file = 'def a():\n    pass\n\n\ndef b():\n    pass\n';
        expect(toolInputLines({ file })).toEqual([{ name: 'file', value: file }]);
        const spaces = `a\n${' '.repeat(200_000)}b`;
        expect(toolInputLines({ spaces })![0]!.value).toBe(spaces);
    });

    it('a name stays on one line, and an empty text is seen', () => {
        expect(toolInputLines({ 'to\nsubject': 'x', '': 'y', note: '', command: '' })).toEqual([
            { value: '""', code: true }, { name: 'to\\nsubject', value: 'x' }, { name: '""', value: 'y' }, { name: 'note', value: '""' },
        ]);
    });

    it('an app gives its own words with an object, for the panel and for the row', () => {
        const words = (input: Record<string, unknown>) => ({ From: input['from'], To: input['to'] });
        const input = { from: 'Lille', to: 'Porto' };
        expect(toolInputLines(input, words)).toEqual([{ name: 'From', value: 'Lille' }, { name: 'To', value: 'Porto' }]);
        expect(describeToolInput(input, words)).toBe('From: Lille\nTo: Porto');
    });

    it('a formatter that wrote the text itself is shown as it wrote it; one that throws is passed over', () => {
        expect(toolInputLines({ path: 'a.ts' }, () => 'a.ts (2 KB)')).toBeNull();
        expect(toolInputLines({ path: 'a.ts' }, () => '')).toBeNull();
        expect(toolInputLines({ path: 'a.ts' }, () => { throw new Error('no'); })).toEqual([{ name: 'path', value: 'a.ts' }]);
    });
});
