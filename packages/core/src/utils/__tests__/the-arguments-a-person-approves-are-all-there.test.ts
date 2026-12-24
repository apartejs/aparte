/**
 * What a tool will receive is what the panel shows, whatever shape the model gave it.
 *
 * "Nothing to show" and "could not be written" were the same answer, `''`, and the approval
 * panel reads `''` as a call with no arguments: a command nested beside three thousand
 * brackets, or sent as a bare string, was approved under a question that said neither.
 */
import { describe, it, expect } from 'vitest';
import { describeToolInput } from '../tool-input.js';

/** `value` inside `depth` arrays, as `JSON.parse` hands it over. */
const nested = (value: unknown, depth: number): unknown => {
    let out = value;
    for (let i = 0; i < depth; i++) out = [out];
    return out;
};

describe('describeToolInput', () => {
    it('writes the arguments however deep the model nests a value', () => {
        const input = { command: 'rm -rf ~/projects', note: nested('x', 20_000) };

        const text = describeToolInput(input);

        expect(text).toContain('"command":"rm -rf ~/projects"');
        // The whole value, and still JSON.
        expect(text.match(/\[/g)).toHaveLength(20_000);
        expect(text.endsWith(`"x"${']'.repeat(20_000)}}`)).toBe(true);
    });

    it('writes on one line what `JSON.stringify` writes on one line', () => {
        const wide = { a: [], b: {}, c: [1, -0.5, true, null, 'é "q" \n'], 'k"ey': { d: [{}, [[]]] }, big: Array.from({ length: 200_000 }, (_, i) => i) };
        const text = describeToolInput({ wide, deep: nested(0, 20_000) });
        expect(text.startsWith(`{"wide":${JSON.stringify(wide)},"deep":[[`)).toBe(true);
    });

    it.each([
        ['a string', 'rm -rf ~', '"rm -rf ~"'],
        ['an empty string', '', '""'],
        ['a number', 0, '0'],
        ['a boolean', false, 'false'],
        ['a list', ['rm', '-rf'], '[\n  "rm",\n  "-rf"\n]'],
    ])('shows arguments that are %s', (_, input, text) => {
        expect(describeToolInput(input)).toBe(text);
    });

    it('says where a value holds itself, and shows the rest', () => {
        const cyclic: Record<string, unknown> = { command: 'rm', twice: [{ a: 1 }] };
        cyclic['again'] = cyclic['twice'];
        cyclic['self'] = cyclic;
        expect(describeToolInput(cyclic)).toBe('{"command":"rm","twice":[{"a":1}],"again":[{"a":1}],"self":"[circular]"}');
    });

    it('says nothing when the call has no arguments', () => {
        for (const none of [undefined, null, {}, []]) expect(describeToolInput(none)).toBe('');
    });

    it('hands a formatter an object only: its own reading is written for one', () => {
        const format = (input: Record<string, unknown>) => `the command ${String(input['command'])}`;
        expect(describeToolInput({ command: 'ls' }, format)).toBe('the command ls');
        expect(describeToolInput('ls', format)).toBe('"ls"');
        expect(describeToolInput(['ls'], format)).toBe('[\n  "ls"\n]');
    });

    it('takes a blank reading for no reading: only `\'\'` is the app showing none', () => {
        const format = (input: Record<string, unknown>) => String(input['command']);
        expect(describeToolInput({ command: ' \n ' }, format)).toBe('{\n  "command": " \\n "\n}');
        expect(describeToolInput({ command: 'ls' }, () => '')).toBe('');
    });
});
