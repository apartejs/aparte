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
