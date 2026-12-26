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

/** The names tools give a whole command line, a text or a list of words. */
const LINES = ['command', 'cmd', 'command_line', 'argv'];
/** What else a tool may run, said by its name: but `args`, a list of words after a `command` or a `cmd`. */
const PARTS = ['args', 'arguments', 'script', 'commands', 'stdin'];
/** A word that does not read as one: empty, or holding a space, a quote or a sign of the shell. */
const ODD = /^$|[\s"'`;|&<>()$]/;

const quoted = (word: unknown): string => (typeof word === 'string' && !/["\p{Cc}]/u.test(word) ? `"${word}"` : JSON.stringify(word));
/** A list of words on one line, each one seen whole. */
const wordsOf = (words: readonly unknown[]): string => words.map((word) => (typeof word === 'string' && !ODD.test(word) ? word : typeof word === 'number' ? String(word) : quoted(word))).join(' ');
/** A command line, as a text or a list of words; `undefined` for anything else. */
const lineOf = (value: unknown): string | undefined => (Array.isArray(value) ? wordsOf(value) : text(value));

/**
 * What the call runs, on one line when there is no doubt: a command, and the words of `args` after it. Which field
 * the tool reads, only the app knows: with two that differ, or one we cannot place, each is said by its name, as the
 * question before it runs says them. `undefined` with no command line, or one that is none.
 */
function commandOf(input: Record<string, unknown>): string | undefined {
    const given = LINES.filter((name) => input[name] != null);
    if (given.length === 0 || given.some((name) => lineOf(input[name]) === undefined)) return undefined;
    const says = (name: string): boolean => input[name] != null && input[name] !== '' && !(Array.isArray(input[name]) && input[name].length === 0);
    const named = given.filter(says), lines = new Set(named.map((name) => lineOf(input[name])!));
    const words = Array.isArray(input['args']) && lines.size === 1 && named.every((name) => name === 'command' || name === 'cmd') ? input['args'] : [];
    const parts = PARTS.filter((name) => says(name) && input[name] !== words);
    if (lines.size > 1 || parts.length > 0) return [...named, ...PARTS.filter(says)].map((name) => `${name}: ${text(input[name]) ?? JSON.stringify(input[name])}`).join('\n');
    return [...lines, ...(words.length > 0 ? [wordsOf(words)] : [])].join(' ');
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
 * Without a `map`: `command` or `cmd` in the input, a text or a list of words, then `args`, with `cwd` ({@link commandOf}); `output`, or `stdout`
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
