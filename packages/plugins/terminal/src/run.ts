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

/** A result that is JSON of a command's, and not a command that printed JSON: it says how it ended, or names its two outputs. */
function written(result: string | undefined): Record<string, unknown> | undefined {
    if (!result?.trimStart().startsWith('{')) return undefined;
    try {
        const value: unknown = JSON.parse(result);
        return isRecord(value) && (typeof (value['exitCode'] ?? value['exit_code']) === 'number' || text(value['stdout']) !== undefined) ? value : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Without a `map`: `command` or `cmd` in the input, a text or a list of words, with `cwd`; `output`, or `stdout`
 * then `stderr`, and `exitCode` in the structured result, or in a result that is their JSON. Else the result, as it is.
 */
export const readRun: CommandMap = (segment) => {
    const input = segment.toolCall?.input ?? {};
    const given = input['command'] ?? input['cmd'];
    const command = Array.isArray(given) ? given.map(String).join(' ') : text(given);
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
