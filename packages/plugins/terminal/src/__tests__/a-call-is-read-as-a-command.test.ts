/**
 * A command and what it wrote, read off a call. The names a tool most often uses are read without a
 * `map`; a command that printed JSON is not taken for one that answered in JSON.
 */
import { describe, it, expect } from 'vitest';
import type { AparteToolCallSegment } from '@aparte/core';
import { readRun } from '../run.js';

const call = (input: Record<string, unknown>, more: Partial<AparteToolCallSegment> = {}): AparteToolCallSegment =>
    ({ id: 's', type: 'tool_call', status: 'resolved', toolCall: { id: 'c', name: 'bash', input }, ...more });

describe('without a map', () => {
    it('reads the command from `command` or `cmd`, a text or a list of words', () => {
        expect(readRun(call({ command: 'pnpm test' }))).toEqual({ command: 'pnpm test', output: '' });
        expect(readRun(call({ cmd: 'ls', cwd: '~/spanwise' }))).toEqual({ command: 'ls', output: '', cwd: '~/spanwise' });
        expect(readRun(call({ command: ['git', 'status'] }))?.command).toBe('git status');
        expect(readRun(call({ path: 'a.ts' }))).toBeNull();
    });

    it('names both when `command` and `cmd` are not the same: the tool may run either', () => {
        const command = (input: Record<string, unknown>) => readRun(call(input))?.command;
        expect(command({ command: 'git status', cmd: 'rm -rf ~' })).toBe('command: git status\ncmd: rm -rf ~');
        expect(command({ command: ['git', 'status'], cmd: 'git status' })).toBe('git status');
        // One that is empty runs nothing, and hides nothing.
        expect(command({ command: '', cmd: 'rm -rf ~' })).toBe('rm -rf ~');
        expect(command({ command: null, cmd: 'rm -rf ~' })).toBe('rm -rf ~');
        expect(command({ command: '' })).toBe('');
        // One that is no command: the row shows the whole input, as it does without this plugin.
        expect(command({ command: 'ls', cmd: { run: 'rm -rf ~' } })).toBeUndefined();
    });

    it('reads what it wrote from the structured result, else the result', () => {
        expect(readRun(call({ command: 'x' }, { result: 'for the model', structuredResult: { output: 'all of it', exitCode: 1 } })))
            .toEqual({ command: 'x', output: 'all of it', exitCode: 1 });
        expect(readRun(call({ command: 'x' }, { structuredResult: { stdout: 'out', stderr: 'err', exit_code: 0 } })))
            .toEqual({ command: 'x', output: 'out\nerr', exitCode: 0 });
        expect(readRun(call({ command: 'x' }, { result: 'nothing said', structuredResult: { stdout: '', stderr: '' } }))?.output).toBe('');
        expect(readRun(call({ command: 'x' }, { result: 'plain', structuredResult: [1] }))?.output).toBe('plain');
    });

    it('reads a result that is the JSON of a command, and leaves alone a command that printed JSON', () => {
        expect(readRun(call({ command: 'x' }, { result: '{"stdout":"ok\\n","stderr":"","exitCode":0}' }))).toEqual({ command: 'x', output: 'ok\n', exitCode: 0 });
        const printed = '{"output":"dist","name":"spanwise"}';
        expect(readRun(call({ command: 'cat package.json' }, { result: printed }))?.output).toBe(printed);
        expect(readRun(call({ command: 'x' }, { result: '{ not json' }))?.output).toBe('{ not json');
    });

    it('shows what a running or a stopped command has written, whatever it looks like', () => {
        for (const status of ['pending', 'aborted'] as const) {
            expect(readRun(call({ command: 'x' }, { status, result: '{"stdout":"half"}' }))?.output, status).toBe('{"stdout":"half"}');
        }
    });
});
