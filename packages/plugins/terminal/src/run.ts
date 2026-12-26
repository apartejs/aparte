/** One command, as the chat shows it: read from the call, by the app's `map` or from the usual names. */
import type { AparteToolCallSegment } from '@aparte/core';

/** A command, and what it wrote. */
export interface AparteCommandRun {
    /** The command line, as it was run. */
    command: string;
    /** What it wrote: all of it, or so far. Its colours (`ESC[32m`) are drawn. */
    output: string;
    /** The folder it ran in, shown before it. */
    cwd?: string;
    /** `0` is a success, any other number a failure; left out or `null`, unknown. */
    exitCode?: number | null;
}

/** Reads a command from a tool's call; `null` for a call that ran none. */
export type CommandMap = (segment: AparteToolCallSegment) => AparteCommandRun | null | undefined;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** A command line, as a text or a list of words; `undefined` for anything else. */
const lineOf = (value: unknown): string | undefined => (Array.isArray(value) ? value.map(String).join(' ') : text(value));

/**
 * What the call runs, from `command` or `cmd`. Which one the tool reads, only the app knows: when they are not the
 * same, both are said, by their names. `undefined` when neither is there, or one of them is no command.
 */
function commandOf(input: Record<string, unknown>): string | undefined {
    const given = ['command', 'cmd'].filter((name) => input[name] != null).map((name) => ({ name, line: lineOf(input[name]) }));
    if (given.length === 0 || given.some(({ line }) => line === undefined)) return undefined;
    const said = given.filter(({ line }) => line !== '');
    return new Set(said.map(({ line }) => line)).size > 1 ? said.map(({ name, line }) => `${name}: ${line}`).join('\n') : said[0]?.line ?? '';
}

/** What the JSON of a command's result is made of. */
const FACTS = new Map([['output', 'string'], ['stdout', 'string'], ['stderr', 'string'], ['exitCode', 'number'], ['exit_code', 'number']]);
/** The texts of a JSON, each with the colon that makes it a name. */
const TEXTS = /"[^"\\]*(?:\\.[^"\\]*)*"(\s*:)?/g;

/**
 * A result that is JSON of a command's, and not a command that printed JSON: it says how it ended, or names its two
 * outputs. The model reads the whole of it, so one that holds anything we would not draw is no such JSON, and is shown
 * as it is: another field, a field of another kind, a name written twice (a parser keeps the last), an output said two ways.
 */
function written(result: string | undefined): Record<string, unknown> | undefined {
    if (!result?.trimStart().startsWith('{')) return undefined;
    try {
        const value: unknown = JSON.parse(result);
        if (!isRecord(value)) return undefined;
        const names = Object.keys(value), { output, stdout, stderr, exitCode, exit_code: exit } = value;
        if (typeof (exitCode ?? exit) !== 'number' && text(stdout) === undefined) return undefined;
        const known = names.every((name) => value[name] === null || typeof value[name] === FACTS.get(name));
        const twice = [...result.matchAll(TEXTS)].filter(([, colon]) => colon).length !== names.length;
        return known && !twice && !(output && (stdout || stderr)) && (exitCode ?? exit) === (exit ?? exitCode) ? value : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Without a `map`: `command` or `cmd` in the input (both, if they differ), a text or a list of words, with `cwd`; `output`, or `stdout`
 * then `stderr`, and `exitCode` in the structured result, or in a result that is their JSON and nothing more. Else the result, as it is.
 */
export const readRun: CommandMap = (segment) => {
    const input = segment.toolCall?.input ?? {};
    const command = commandOf(input);
    if (command === undefined) return null;
    const cwd = text(input['cwd']);
    // Until it ends, `result` is what it has written so far.
    const ended = segment.status === 'resolved' || segment.status === 'failed';
    const facts = !ended ? undefined : isRecord(segment.structuredResult) ? segment.structuredResult : written(segment.result);
    const both = [text(facts?.['stdout']), text(facts?.['stderr'])].filter(Boolean).join('\n');
    const named = text(facts?.['output']) ?? (facts && 'stdout' in facts ? both : undefined);
    const exitCode = facts?.['exitCode'] ?? facts?.['exit_code'];
    return {
        command,
        output: named ?? segment.result ?? '',
        ...(cwd ? { cwd } : {}),
        ...(typeof exitCode === 'number' ? { exitCode } : {}),
    };
};
